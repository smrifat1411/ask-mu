"""Run with: uv run python -m unittest

Tests for the data and scoring behind the notice, duplicate and knowledge models.
They need no training run, no PyTorch and no database.
"""

import csv
import json
import random
import tempfile
import unittest
from importlib.util import find_spec
from pathlib import Path
from unittest import mock

import numpy as np
from fastapi.testclient import TestClient
from sklearn.feature_extraction.text import TfidfVectorizer
from tokenizers import Tokenizer
from tokenizers.models import WordLevel
from tokenizers.pre_tokenizers import Whitespace

import knowledge
import predict
import serve
import train
import train_duplicates
import train_notices
from test_models import tiny_models
from text import MAX_TOKENS, is_bangla, normalize, notice_text
from train_notices import CATEGORIES, FALLBACK, decide, scores


def notice_row(category, predicted_urgent="", title="A notice"):
    return {"category": category, "urgent": predicted_urgent, "title": title}


class LabelSheetTests(unittest.TestCase):
    """The labels are data the tests can hold to their own rules."""

    @classmethod
    def setUpClass(cls):
        with train_notices.LABELS.open(encoding="utf-8", newline="") as sheet:
            cls.rows = list(csv.DictReader(sheet))

    def test_every_label_is_a_known_category(self):
        self.assertEqual(
            {row["category"] for row in self.rows} - set(CATEGORIES), set()
        )

    def test_a_notice_is_labelled_once(self):
        hashes = [row["content_hash"] for row in self.rows]
        self.assertEqual(len(hashes), len(set(hashes)))

    def test_urgent_marks_only_fit_their_category(self):
        for row in self.rows:
            if row["urgent"] == "class_cancel":
                self.assertEqual(row["category"], "class_change", row["title"])
            elif row["urgent"] == "exam_change":
                self.assertEqual(row["category"], "exam", row["title"])
            else:
                self.assertEqual(row["urgent"], "", row["title"])

    def test_every_duplicate_pair_points_at_labelled_notices(self):
        known = {row["content_hash"] for row in self.rows}
        with train_duplicates.PAIRS.open(encoding="utf-8", newline="") as sheet:
            for pair in csv.DictReader(sheet):
                self.assertIn(pair["first_hash"], known)
                self.assertIn(pair["second_hash"], known)

    def test_the_second_labeller_cannot_see_the_first_labels(self):
        with train_notices.SECOND_LABELS.open(
            encoding="utf-8-sig", newline=""
        ) as sheet:
            rows = list(csv.DictReader(sheet))
        self.assertGreaterEqual(len(rows), 80)
        self.assertEqual(
            list(rows[0]), ["content_hash", "title", "opening", "category"]
        )

    def test_no_synthetic_notice_copies_a_real_title(self):
        real = {normalize(row["title"]) for row in self.rows}
        for row in train_notices.synthetic():
            self.assertNotIn(normalize(row["text"]), real)

    def test_no_bangla_check_line_is_a_training_line(self):
        trained = {normalize(row["text"]) for row in train_notices.synthetic()}
        with train_notices.BANGLA_CHECK.open(encoding="utf-8", newline="") as sheet:
            for row in csv.DictReader(sheet):
                self.assertNotIn(normalize(row["text"]), trained)

    def test_bangla_training_rows_cover_every_category(self):
        # Bangla only in the rare categories taught the model that Bangla means result
        rows = train_notices.synthetic()
        covered = {row["category"] for row in rows if is_bangla(row["text"])}
        self.assertEqual(covered, set(CATEGORIES))

    def test_synthetic_rows_use_known_categories(self):
        self.assertEqual(
            {row["category"] for row in train_notices.synthetic()} - set(CATEGORIES),
            set(),
        )

    def test_the_test_set_is_only_the_newest_notices(self):
        rows = [
            {"published": "2024-05-31", "title": "old"},
            {"published": train_notices.TEST_FROM, "title": "new"},
        ]
        older, newest = train_notices.split(rows)
        self.assertEqual([row["title"] for row in older], ["old"])
        self.assertEqual([row["title"] for row in newest], ["new"])


class LoadTests(unittest.TestCase):
    def sheets(self, folder, labels, notices):
        text, sheet = Path(folder) / "text.csv", Path(folder) / "labels.csv"
        with text.open("w", encoding="utf-8", newline="") as out:
            writer = csv.DictWriter(out, ["content_hash", "title", "body", "original_url"])
            writer.writeheader()
            writer.writerows(notices)
        with sheet.open("w", encoding="utf-8", newline="") as out:
            writer = csv.DictWriter(
                out,
                ["content_hash", "published", "title", "category", "urgent", "keyword_category"],
            )
            writer.writeheader()
            writer.writerows(labels)
        return text, sheet

    def label(self, hash_, category):
        return {
            "content_hash": hash_,
            "published": "2020-01-01",
            "title": "T",
            "category": category,
            "urgent": "",
        }

    def notice(self, hash_, body="same text"):
        return {
            "content_hash": hash_,
            "title": "T",
            "body": body,
            "original_url": "",
        }

    def test_an_exact_repost_is_kept_once(self):
        with tempfile.TemporaryDirectory() as folder:
            text, sheet = self.sheets(
                folder,
                [self.label("a", "exam"), self.label("b", "exam")],
                [self.notice("a"), self.notice("b")],
            )
            with (
                mock.patch.object(train_notices, "TEXT", text),
                mock.patch.object(train_notices, "LABELS", sheet),
            ):
                self.assertEqual(len(train_notices.load()), 1)

    def test_one_text_with_two_labels_stops_the_run(self):
        with tempfile.TemporaryDirectory() as folder:
            text, sheet = self.sheets(
                folder,
                [self.label("a", "exam"), self.label("b", "event")],
                [self.notice("a"), self.notice("b")],
            )
            with (
                mock.patch.object(train_notices, "TEXT", text),
                mock.patch.object(train_notices, "LABELS", sheet),
            ):
                with self.assertRaises(SystemExit):
                    train_notices.load()


class NoticeScoreTests(unittest.TestCase):
    def test_low_confidence_becomes_general(self):
        table = np.zeros((1, len(CATEGORIES)))
        table[0, CATEGORIES.index("exam")] = 0.29
        self.assertEqual(decide(table, 0.3), [FALLBACK])

    def test_confidence_at_the_threshold_keeps_the_category(self):
        table = np.zeros((1, len(CATEGORIES)))
        table[0, CATEGORIES.index("exam")] = 0.3
        self.assertEqual(decide(table, 0.3), ["exam"])

    def test_macro_f1_leaves_out_categories_with_no_notices(self):
        rows = [notice_row("exam"), notice_row("holiday")]
        report = scores(rows, ["exam", "holiday"])
        self.assertEqual(report["macro_f1"], 1.0)
        self.assertEqual(set(report["f1"]), {"exam", "holiday"})

    def test_a_small_category_counts_as_much_as_a_big_one(self):
        rows = [notice_row("exam")] * 9 + [notice_row("result")]
        report = scores(rows, ["exam"] * 10)
        self.assertLess(report["macro_f1"], 0.6)
        self.assertEqual(report["accuracy"], 0.9)

    def test_a_cancellation_filed_as_general_is_a_miss(self):
        rows = [notice_row("class_change", "class_cancel")] * 2
        report = scores(rows, ["class_change", "general"])
        recall = report["class_cancel_recall"]
        self.assertEqual((recall["recall"], recall["n"]), (0.5, 2))
        self.assertLess(recall["range"][0], 0.5)
        self.assertGreater(recall["range"][1], 0.5)

    def test_an_exam_change_must_land_in_exam(self):
        rows = [notice_row("exam", "exam_change")]
        self.assertEqual(scores(rows, ["general"])["exam_change_recall"]["recall"], 0.0)

    def test_no_urgent_notices_gives_no_score_rather_than_zero(self):
        report = scores([notice_row("exam")], ["exam"])
        self.assertIsNone(report["class_cancel_recall"]["recall"])

    def test_a_report_names_the_categories_it_could_not_measure(self):
        report = scores([notice_row("exam")], ["exam"])
        self.assertIn("admission", report["not_measured"])
        self.assertNotIn("exam", report["not_measured"])

    def test_the_exam_schedule_section_beats_the_model_as_served(self):
        rows = [
            {"original_url": "https://x/exam_schedule/1"},
            {"original_url": "https://x/notice_board/2"},
        ]
        self.assertEqual(
            train_notices.served(rows, ["general", "general"]), ["exam", "general"]
        )

    def test_bangla_is_scored_apart(self):
        rows = [notice_row("exam", title="পরীক্ষা"), notice_row("exam", title="Exam")]
        report = scores(rows, ["general", "exam"])
        self.assertEqual(report["bangla_accuracy"], {"accuracy": 0.0, "n": 1})


class OneLookTests(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.report = Path(folder.name) / "report.json"
        patch = mock.patch.object(train_notices, "REPORT", self.report)
        patch.start()
        self.addCleanup(patch.stop)

    def rows(self, published, category, text):
        return {
            "published": published,
            "title": text,
            "text": text,
            "category": category,
            "urgent": "",
            "keyword_category": category,
            "original_url": "",
        }

    def data(self):
        older = [
            self.rows("2020-01-01", category, f"older {category} {i}")
            for category in CATEGORIES
            for i in range(3)
        ]
        newest = [self.rows("2025-01-01", "exam", "newest exam 1")]
        return older + newest

    def spy(self):
        """A fake model that records every text it learns from."""
        learned = []

        def train(text, category):
            learned.extend(text)
            return lambda texts: np.tile(
                [1.0] + [0.0] * (len(CATEGORIES) - 1), (len(texts), 1)
            )

        return learned, train

    def run_test(self, again=False):
        learned, train = self.spy()
        with (
            mock.patch.object(train_notices, "load", self.data),
            mock.patch.object(train_notices, "synthetic", list),
            mock.patch.object(train_notices, "fit_tfidf", train),
            mock.patch.object(train_notices, "fit_vectors", lambda embed: train),
            mock.patch.object(train_notices, "Network"),
            mock.patch("builtins.print"),
        ):
            train_notices.test(again)
        return learned

    def test_no_newest_notice_is_learned_from(self):
        learned = self.run_test()
        self.assertTrue(learned)
        self.assertNotIn("newest exam 1", learned)

    def test_a_training_line_copying_a_test_notice_stops_the_look(self):
        with mock.patch.object(train_notices, "copied_lines", return_value=["a copy"]):
            with self.assertRaisesRegex(SystemExit, "a copy"):
                self.run_test()
        self.assertFalse(self.report.exists())

    def test_a_second_look_is_refused(self):
        self.run_test()
        with self.assertRaises(SystemExit):
            self.run_test()

    def test_a_second_look_can_be_recorded_on_purpose(self):
        self.run_test()
        self.run_test(again=True)
        self.assertEqual(json.loads(self.report.read_text("utf-8"))["looks"], 2)

    def test_a_copied_training_line_stops_the_look(self):
        copy = {"text": "one two three four five six seven eight", "category": "exam"}
        newest = [{"text": "x one two three four five six seven eight y"}]
        self.assertEqual(train_notices.copied_lines([copy], newest), [copy["text"]])

    def test_a_shared_short_phrase_is_not_a_copy(self):
        line = {"text": "one two three four five six seven", "category": "exam"}
        newest = [{"text": "one two three four five six seven"}]
        self.assertEqual(train_notices.copied_lines([line], newest), [])

    def test_cross_validation_holds_each_notice_out(self):
        rows = [
            self.rows("2020-01-01", category, f"{category} {i}")
            for category in ("exam", "holiday")
            for i in range(train_notices.FOLDS * 2)
        ]
        learned_per_fit = []

        def train(text, category):
            learned_per_fit.append(set(text))
            return lambda texts: np.tile(
                [1.0] + [0.0] * (len(CATEGORIES) - 1), (len(texts), 1)
            )

        train_notices.cross_validate(rows, train, [])
        every = {row["text"] for row in rows}
        for learned in learned_per_fit:
            self.assertLess(len(learned), len(every))
        self.assertEqual(len(learned_per_fit), train_notices.FOLDS * len(train_notices.CV_SEEDS))


class VectorModelTests(unittest.TestCase):
    def rows(self):
        text = [f"{category} {i}" for category in CATEGORIES for i in range(3)]
        return text, [line.split()[0] for line in text]

    def network(self, text):
        return [float(CATEGORIES.index(text.split()[1]) == i) for i in range(len(CATEGORIES))]

    def test_scores_come_back_in_category_order(self):
        text, category = self.rows()
        embed = train_notices.embedder(self.network)
        table = train_notices.fit_vectors(embed)(text, category)(["exam 9"])
        self.assertEqual(CATEGORIES[table[0].argmax()], "exam")

    def test_each_text_is_embedded_once(self):
        network = mock.Mock(side_effect=self.network)
        embed = train_notices.embedder(network)
        embed(["exam 1", "exam 1"])
        embed(["exam 1"])
        self.assertEqual(network.call_count, 1)

    def test_embedding_uses_the_passage_prefix(self):
        network = mock.Mock(return_value=[1.0])
        train_notices.embedder(network)(["Notice"])
        self.assertEqual(network.call_args.args[0], "passage: notice")


class NoticeTextTests(unittest.TestCase):
    def test_a_notice_without_a_body_is_only_its_title(self):
        self.assertEqual(notice_text("Title", None), "Title\n")

    def test_a_long_notice_is_cut_the_same_way_everywhere(self):
        text = notice_text("T", "x" * 9000)
        self.assertEqual(len(text), 1500)


class DuplicateTrainingTests(unittest.TestCase):
    def test_a_repost_keeps_words_of_the_notice(self):
        rng = random.Random(1)
        title = "All classes are suspended tomorrow"
        body = "Classes are suspended. Offices stay open."
        for _ in range(30):
            post = train_duplicates.repost(title, body, rng)
            self.assertTrue("suspended" in post)

    def test_a_notice_with_no_body_reposts_its_title(self):
        rng = random.Random(1)
        for _ in range(30):
            self.assertIn("Routine", train_duplicates.repost("Routine", "", rng))

    def test_precision_and_recall(self):
        report = train_duplicates.measure([1, 1, 0, 0], [True, False, True, False])
        self.assertEqual((report["precision"], report["recall"]), (0.5, 0.5))
        self.assertEqual(report["wrong_merges"], 1)

    def test_no_prediction_is_not_a_division_by_zero(self):
        report = train_duplicates.measure([1, 0], [False, False])
        self.assertEqual((report["precision"], report["recall"]), (0.0, 0.0))

    def test_the_threshold_climbs_past_a_wrong_pair(self):
        chosen = train_duplicates.pick_threshold([1, 1, 0], np.array([0.9, 0.8, 0.7]))
        self.assertEqual(chosen, 0.8)

    def test_exactly_the_target_precision_is_enough(self):
        truth = [1] * 19 + [0]
        scores_ = np.array([0.9] * 19 + [0.8])
        self.assertEqual(train_duplicates.pick_threshold(truth, scores_), 0.8)

    def test_just_under_the_target_precision_is_not(self):
        truth = [1] * 18 + [0]
        scores_ = np.array([0.9] * 18 + [0.8])
        self.assertEqual(train_duplicates.pick_threshold(truth, scores_), 0.9)

    def test_window_report_counts_only_real_close_pairs(self):
        pairs = [
            {"label": 1, "kind": "real", "days": 0},
            {"label": 0, "kind": "real", "days": 3},
            {"label": 0, "kind": "real", "days": 4},
            {"label": 1, "kind": "simulated", "days": 0},
        ]
        report = train_duplicates.window_report(pairs, [True, True, True, True])
        self.assertEqual(
            report,
            {
                "pairs": 2,
                "merges": 2,
                "wrong_merges": 1,
                "real_reposts": 1,
                "real_reposts_found": 1,
            },
        )

    def test_with_no_safe_threshold_nothing_merges(self):
        self.assertEqual(
            train_duplicates.pick_threshold([0, 0], np.array([0.2, 0.3])), 1.0
        )


class KnowledgeTests(unittest.TestCase):
    PAGES = [{"slug": "a"}, {"slug": "b"}, {"slug": "c"}, {"slug": "d"}]

    def test_every_relevant_page_exists(self):
        known = {page["slug"] for page in knowledge.load_pages()}
        for topic, slugs in knowledge.RELEVANT.items():
            self.assertEqual(set(slugs) - known, set(), topic)

    def test_unseen_topics_are_real_topics(self):
        self.assertLessEqual(set(knowledge.UNSEEN_TOPICS), set(knowledge.RELEVANT))

    def test_a_page_in_the_first_three_is_a_hit(self):
        with mock.patch.dict(knowledge.RELEVANT, {"t": ["c"]}):
            found = knowledge.hits([{"topic": "t"}], [[0, 1, 2, 3]], self.PAGES)
        self.assertEqual(found, [True])

    def test_a_page_in_fourth_place_is_a_miss(self):
        with mock.patch.dict(knowledge.RELEVANT, {"t": ["d"]}):
            found = knowledge.hits([{"topic": "t"}], [[0, 1, 2, 3]], self.PAGES)
        self.assertEqual(found, [False])

    def test_rank_puts_the_closest_page_first(self):
        questions = np.array([[1.0, 0.0]])
        pages = np.array([[0.0, 1.0], [1.0, 0.0]])
        self.assertEqual(list(knowledge.rank(questions, pages)[0]), [1, 0])

    def test_styles_are_scored_apart(self):
        rows = [
            {"topic": "t", "style": "banglish"},
            {"topic": "t", "style": "english"},
        ]
        with mock.patch.dict(knowledge.RELEVANT, {"t": ["a"]}):
            report = knowledge.report(rows, [[0, 1, 2, 3], [1, 2, 3, 0]], self.PAGES)
        self.assertEqual((report["banglish"], report["english"]), (1.0, 0.0))
        self.assertIsNone(report["bangla"])


class TrainingRowTests(unittest.TestCase):
    def test_a_test_question_never_reaches_training(self):
        with tempfile.TemporaryDirectory() as folder:
            dataset = Path(folder) / "questions.jsonl"
            sheet = Path(folder) / "test_questions.csv"
            lines = [{"text": "Fee koto"}, {"text": "library kothay"}]
            dataset.write_text("\n".join(json.dumps(row) for row in lines), "utf-8")
            sheet.write_text("question,topic,language_style,writer\nfee koto,fees,banglish,A\n", "utf-8")
            with (
                mock.patch.object(train, "DATASET", dataset),
                mock.patch.object(train, "TEST_SET", sheet),
            ):
                every, kept = train.dataset_rows()
        self.assertEqual(len(every), 2)
        self.assertEqual([row["text"] for row in kept], ["library kothay"])


class PairTests(unittest.TestCase):
    def row(self, hash_, published, text="All classes are suspended on the fifth"):
        return {
            "content_hash": hash_,
            "published": published,
            "title": "A title long enough to repost",
            "body": text,
            "full": f"A title long enough to repost\n{text}",
        }

    def vectorizer(self, rows):
        return TfidfVectorizer(analyzer="char_wb", ngram_range=(2, 5)).fit(
            train_duplicates.clean(row["full"]) for row in rows
        )

    def test_a_pair_across_the_time_split_is_left_out(self):
        rows = [self.row("a", "2020-01-01"), self.row("b", "2025-01-01")]
        pairs = train_duplicates.build_pairs(rows, set(), self.vectorizer(rows))
        self.assertFalse([pair for pair in pairs if pair["kind"] == "real"])

    def test_a_listed_pair_is_a_positive_and_others_are_negatives(self):
        rows = [
            self.row("a", "2020-01-01"),
            self.row("b", "2020-01-02"),
            self.row("c", "2020-01-03"),
        ]
        same = {frozenset(("a", "b"))}
        real = [
            pair
            for pair in train_duplicates.build_pairs(rows, same, self.vectorizer(rows))
            if pair["kind"] == "real"
        ]
        self.assertEqual(sorted(pair["label"] for pair in real), [0, 0, 1])
        self.assertEqual(sorted(pair["days"] for pair in real), [1, 1, 2])


class HeldOutReportTests(unittest.TestCase):
    def test_a_declined_out_of_scope_message_counts(self):
        labels = ["fees", "out_of_scope"]
        rows = [
            {"topic": "out_of_scope", "style": "english"},
            {"topic": "fees", "style": "english"},
        ]
        scores_ = np.array([[0.6, 0.4], [0.1, 0.9]])
        report = train.report(rows, scores_, labels)
        self.assertEqual(report["validation"]["overall"], 0.0)
        self.assertEqual(report["validation_out_of_scope_declined"], 1.0)


class SmallFileTests(unittest.TestCase):
    full = {"banglish": 0.90, "bangla": 0.84, "english": 0.85}

    def test_a_small_rounding_loss_passes(self):
        train.check_small_file(self.full, {**self.full, "bangla": 0.83})

    def test_a_small_file_that_scores_higher_passes(self):
        train.check_small_file(self.full, {**self.full, "bangla": 0.90})

    def test_one_style_losing_too_much_stops_the_run(self):
        with self.assertRaisesRegex(SystemExit, "bangla"):
            train.check_small_file(self.full, {**self.full, "bangla": 0.80})


@unittest.skipUnless(find_spec("torch"), "needs: uv run --group train")
class DeviceTests(unittest.TestCase):
    def test_training_on_the_gpu_is_held_to_a_memory_limit(self):
        import finetune

        with (
            mock.patch("torch.backends.mps.is_available", return_value=True),
            mock.patch("torch.mps.set_per_process_memory_fraction") as limit,
        ):
            self.assertEqual(finetune.device(), "mps")
        limit.assert_called_once_with(finetune.GPU_MEMORY)
        self.assertLess(finetune.GPU_MEMORY, 1)


@unittest.skipUnless(find_spec("torch"), "needs: uv run --group train")
class ShipTests(unittest.TestCase):
    """The threshold must be measured on what serves: the int8 network averaged with TF-IDF."""

    def ship(self, folder, reports):
        import finetune

        rows = [
            {"text": "a", "topic": "fees", "split": "train"},
            {"text": "b", "topic": "fees", "split": "validation"},
        ]
        args = mock.Mock(
            base="base", epochs=1, lr=0.1, batch=1, freeze_embeddings=True
        )
        size = len(finetune.TOPICS)
        self.rows = rows
        self.tfidf = np.full((1, size), 1 / size)
        self.full = np.eye(1, size)
        logits = np.arange(size, dtype=float)
        self.network = predict.softmax(logits)
        network = mock.Mock(return_value=logits)
        with (
            mock.patch.object(finetune, "dataset_rows", return_value=([], rows)),
            mock.patch.object(finetune, "tfidf_scores", return_value=self.tfidf) as tfidf,
            mock.patch.object(finetune, "fit", return_value=(mock.Mock(), mock.Mock())) as fit,
            mock.patch.object(finetune, "probabilities", return_value=self.full),
            mock.patch.object(finetune, "save_small"),
            mock.patch.object(finetune, "Network", return_value=network),
            mock.patch.object(finetune, "report", side_effect=reports) as report,
            mock.patch.object(finetune, "sha256", return_value="hash"),
            mock.patch.object(finetune, "code_version", return_value="test"),
            mock.patch.object(finetune, "FOLDER", Path(folder)),
        ):
            try:
                finetune.ship(args)
            finally:
                self.report, self.fit, self.tfidf_scores = report, fit, tfidf

    def result(self, bangla=0.9, threshold=0.4):
        return {
            "threshold": threshold,
            "validation": {"banglish": 0.9, "bangla": bangla, "english": 0.9},
        }

    def test_the_threshold_comes_from_the_average_of_the_small_file(self):
        with tempfile.TemporaryDirectory() as folder:
            self.ship(folder, [self.result(threshold=0.7), self.result()])
            meta = json.loads((Path(folder) / "meta.json").read_text("utf-8"))
        self.assertEqual(meta["threshold"], 0.4)
        full, small = self.report.call_args_list
        np.testing.assert_allclose(full.args[1], (self.tfidf + self.full) / 2)
        np.testing.assert_allclose(small.args[1], (self.tfidf + self.network) / 2)

    def test_the_held_out_models_never_see_the_validation_rows(self):
        with tempfile.TemporaryDirectory() as folder:
            self.ship(folder, [self.result(), self.result()])
        train, validation = self.rows[:1], self.rows[1:]
        self.tfidf_scores.assert_called_once_with(train, validation)
        held_out, final = self.fit.call_args_list
        self.assertEqual(held_out.args[1], ["a"])
        self.assertEqual(final.args[1], ["a", "b"])

    def test_a_bad_small_file_stops_before_the_final_fit(self):
        with tempfile.TemporaryDirectory() as folder:
            with self.assertRaises(SystemExit):
                self.ship(folder, [self.result(), self.result(bangla=0.8)])
        self.assertEqual(self.fit.call_count, 1)


class SoftmaxTests(unittest.TestCase):
    def test_scores_sum_to_one(self):
        self.assertAlmostEqual(
            float(predict.softmax(np.array([1.0, 2.0, 3.0])).sum()), 1.0
        )

    def test_very_large_scores_do_not_overflow(self):
        result = predict.softmax(np.array([1000.0, 1001.0]))
        self.assertTrue(np.isfinite(result).all())


class NetworkTests(unittest.TestCase):
    def network(self, folder):
        tokenizer = Tokenizer(WordLevel({"a": 0, "[UNK]": 1}, unk_token="[UNK]"))
        tokenizer.pre_tokenizer = Whitespace()
        tokenizer.save(str(Path(folder) / "tokenizer.json"))
        session = mock.Mock()
        session.run.return_value = [np.array([[0.5, 0.5]])]
        with mock.patch("onnxruntime.InferenceSession", return_value=session):
            return predict.Network(Path(folder)), session

    def test_a_long_message_is_cut_to_the_token_limit(self):
        with tempfile.TemporaryDirectory() as folder:
            network, session = self.network(folder)
            network(" ".join(["a"] * (MAX_TOKENS * 3)))
        inputs = session.run.call_args.args[1]
        self.assertEqual(inputs["input_ids"].shape, (1, MAX_TOKENS))
        self.assertEqual(inputs["attention_mask"].shape, (1, MAX_TOKENS))

    def test_settings_come_from_the_file_beside_the_model(self):
        with tempfile.TemporaryDirectory() as folder:
            (Path(folder) / "meta.json").write_text(
                json.dumps({"threshold": 0.7}), "utf-8"
            )
            network, _ = self.network(folder)
        self.assertEqual(network.meta["threshold"], 0.7)

    def test_it_returns_one_row(self):
        with tempfile.TemporaryDirectory() as folder:
            network, _ = self.network(folder)
            self.assertEqual(list(network("a")), [0.5, 0.5])


class TryPageTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.patch = mock.patch.object(serve, "load", return_value=tiny_models())
        cls.patch.start()
        cls.context = TestClient(serve.app)
        cls.client = cls.context.__enter__()

    @classmethod
    def tearDownClass(cls):
        cls.context.__exit__(None, None, None)
        cls.patch.stop()

    def test_the_page_is_served(self):
        response = self.client.get("/try")
        self.assertEqual(response.status_code, 200)
        self.assertIn("Try the models", response.text)

    def test_the_page_never_puts_answers_in_as_html(self):
        self.assertNotIn("innerHTML", self.client.get("/try").text)

    def test_search_returns_the_top_pages_with_links(self):
        pages = self.client.post("/search", json={"text": "fee koto"}).json()["pages"]
        self.assertEqual(len(pages), knowledge.TOP)
        self.assertTrue(pages[0]["url"].startswith("https://metrouni.edu.bd/sites/"))

    def test_search_needs_text(self):
        self.assertEqual(
            self.client.post("/search", json={"text": " "}).status_code, 422
        )


@unittest.skipUnless(find_spec("torch"), "needs: uv run --group train")
class FloatProductTests(unittest.TestCase):
    """Int8 products round activations differently per CPU; float ones do not."""

    def test_an_int8_product_becomes_float_on_its_stored_weights(self):
        import onnx
        import onnxruntime
        from onnx import TensorProto, helper, numpy_helper
        from onnxruntime.quantization import QuantType, quantize_dynamic

        from export import float_matmuls

        rng = np.random.default_rng(0)
        weights = rng.normal(size=(8, 4)).astype(np.float32)
        graph = helper.make_graph(
            [helper.make_node("MatMul", ["x", "w"], ["y"])],
            "product",
            [helper.make_tensor_value_info("x", TensorProto.FLOAT, [None, 8])],
            [helper.make_tensor_value_info("y", TensorProto.FLOAT, [None, 4])],
            [numpy_helper.from_array(weights, "w")],
        )
        with tempfile.TemporaryDirectory() as folder:
            full, small = Path(folder, "full.onnx"), Path(folder, "small.onnx")
            opset = [helper.make_opsetid("", 17)]  # as export.py writes
            onnx.save(helper.make_model(graph, opset_imports=opset, ir_version=8), full)
            quantize_dynamic(full, small, weight_type=QuantType.QInt8, per_channel=True)
            float_matmuls(small)
            model = onnx.load(small)
            self.assertEqual([node.op_type for node in model.graph.node], ["MatMul"])
            stored = numpy_helper.to_array(model.graph.initializer[0])
            np.testing.assert_allclose(
                stored, weights, atol=np.abs(weights).max() / 127
            )
            x = rng.normal(size=(3, 8)).astype(np.float32)
            session = onnxruntime.InferenceSession(
                small, providers=["CPUExecutionProvider"]
            )
            np.testing.assert_allclose(
                session.run(None, {"x": x})[0], x @ stored, rtol=1e-5
            )


if __name__ == "__main__":
    unittest.main()
