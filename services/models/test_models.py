"""Run with: uv run python -m unittest

These fit a tiny model of their own, so they need no training run.
"""

import csv
import dataclasses
import json
import random
import tempfile
import time
import unicodedata
import unittest
from pathlib import Path
from unittest import mock

import joblib
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.linear_model import LogisticRegression
import numpy as np
import sklearn
from fastapi.testclient import TestClient

import duplicates
import evaluate
import generate
import predict
import serve
import train
import train_notices
from audience import AUDIENCE_CATEGORIES, audience
from predict import Models
from spelling import Speller, one_edit
from text import MAX_TEXT, OUT_OF_SCOPE, STYLES, TOPICS, is_bangla, normalize

BANGLA_WORD = "কোথায়"  # holds a letter with two valid encodings


def fake_embedder(text):
    """Stands in for the network: one fixed vector for each kind of text."""
    if text.startswith("query: "):
        return [0.5, 0.5, 0.0]
    if "holiday" in text:
        return [1.0, 0.0, 0.0]
    if "routine" in text:
        return [0.0, 1.0, 0.0]
    return [0.0, 0.0, 1.0]


def tiny_models(threshold=0.5):
    intent_rows = [
        ("routine dao", "routine_today"),
        ("ajker routine dao", "routine_today"),
        ("রুটিন দাও", "routine_today"),
        ("আজকের রুটিন দাও", "routine_today"),
        (f"library {BANGLA_WORD}", "library"),
        (f"লাইব্রেরি {BANGLA_WORD}", "library"),
        ("library kothay", "library"),
        ("where is the library", "library"),
    ]
    language_rows = [
        ("routine dao", "banglish"),
        ("kothay ache", "banglish"),
        ("kothay dao", "banglish"),
        ("where is the library", "english"),
        ("where is the room", "english"),
        ("what is the time", "english"),
    ]
    notice_vectors = [
        ([1.0, 0.0, 0.0], "holiday"),
        ([1.0, 0.1, 0.0], "holiday"),
        ([0.9, 0.0, 0.1], "holiday"),
        ([0.0, 1.0, 0.0], "exam"),
        ([0.1, 1.0, 0.0], "exam"),
        ([0.0, 0.9, 0.1], "exam"),
        ([0.0, 0.0, 1.0], "general"),
        ([0.1, 0.0, 0.9], "general"),
    ]
    similar = TfidfVectorizer(analyzer="char_wb", ngram_range=(2, 5)).fit(
        ["all classes are suspended on 5 november", "cse mid term routine"]
    )
    same = LogisticRegression().fit(
        [[1.0, 1.0, 1.0], [0.9, 1.0, 1.0], [0.1, 0.2, 0.0], [0.2, 0.1, 1.0]],
        [1, 1, 0, 0],
    )
    return Models(
        train.text_model((2, 4), 10).fit(*zip(*intent_rows)),
        train.text_model((1, 3), 10).fit(*zip(*language_rows)),
        {
            "intent": {"threshold": threshold},
            "code_version": "test",
            "dataset_sha256": "abc",
            "created": "now",
            "majority_topic": "library",
        },
        {
            "model": LogisticRegression(C=100).fit(*zip(*notice_vectors)),
            "threshold": 0.2,
        },
        {"vectorizer": similar, "model": same, "threshold": 0.5},
        fake_embedder,
    )


class TextTests(unittest.TestCase):
    def test_both_encodings_of_a_bangla_word_become_one(self):
        self.assertEqual(
            normalize(unicodedata.normalize("NFD", BANGLA_WORD)),
            normalize(unicodedata.normalize("NFC", BANGLA_WORD)),
        )

    def test_case_and_spacing_do_not_matter(self):
        self.assertEqual(normalize("  Bus   KOTHAY\n"), "bus kothay")

    def test_any_bangla_letter_makes_it_bangla(self):
        self.assertTrue(is_bangla("CSE department এর head"))
        self.assertFalse(is_bangla("aj class ache"))


class CpuQuotaTests(unittest.TestCase):
    def test_threads_follow_the_container_limit(self):
        with tempfile.TemporaryDirectory() as folder:
            limit = Path(folder) / "cpu.max"
            for text, threads in [("200000 100000\n", 2), ("50000 100000\n", 1), ("max 100000\n", 0)]:
                limit.write_text(text)
                self.assertEqual(predict.cpu_quota(limit), threads, text)
            self.assertEqual(predict.cpu_quota(Path(folder) / "missing"), 0)


class DatasetTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.templates = generate.parse()
        cls.rows = generate.build(cls.templates)
        cls.train = [r for r in cls.rows if r["split"] == "train"]
        cls.validation = [r for r in cls.rows if r["split"] == "validation"]

    def test_every_topic_has_every_language_style(self):
        found = {(t["topic"], t["style"]) for t in self.templates}
        self.assertEqual(found, {(t, s) for t in TOPICS for s in STYLES})

    def test_validation_covers_every_topic_and_style(self):
        found = {(r["topic"], r["style"]) for r in self.validation}
        self.assertEqual(found, {(t, s) for t in TOPICS for s in STYLES})

    def test_about_a_fifth_of_the_templates_are_held_out(self):
        share = len({r["template"] for r in self.validation}) / len(self.templates)
        self.assertAlmostEqual(share, generate.VALIDATION_SHARE, delta=0.05)

    def test_no_template_is_on_both_sides(self):
        self.assertFalse({r["template"] for r in self.train} & {r["template"] for r in self.validation})

    def test_no_sentence_is_on_both_sides(self):
        train = {normalize(r["text"]) for r in self.train}
        self.assertFalse(train & {normalize(r["text"]) for r in self.validation})

    def test_each_sentence_appears_once(self):
        texts = [normalize(r["text"]) for r in self.rows]
        self.assertEqual(len(texts), len(set(texts)))

    def test_validation_is_not_augmented(self):
        self.assertFalse(any(r["augmented"] for r in self.validation))
        self.assertTrue(any(r["augmented"] for r in self.train))

    def test_final_rows_stay_out_of_train(self):
        held_out = {r["template"] for r in self.validation}
        final = [r for r in self.rows if r["split"] == "final"]
        self.assertTrue(final)
        self.assertTrue(all(r["template"] in held_out for r in final))

    def test_same_seed_gives_the_same_data(self):
        self.assertEqual(generate.build(self.templates), self.rows)

    def test_another_seed_gives_other_data(self):
        self.assertNotEqual(generate.build(self.templates, seed=14), self.rows)

    def test_same_text_under_two_topics_stops_the_run(self):
        pair = [
            {"id": "a/english/1", "topic": "library", "style": "english", "pattern": "same text"},
            {"id": "b/english/1", "topic": "career", "style": "english", "pattern": "Same  Text"},
        ]
        with self.assertRaisesRegex(ValueError, "labelled library and career"):
            generate.render(pair, random.Random(1))

    def test_a_template_with_a_bad_style_is_refused(self):
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / "t.txt"
            path.write_text("== library\nhindi: kya\n", "utf-8")
            with self.assertRaisesRegex(ValueError, "expected 'style: pattern'"):
                generate.parse(path)


class BaselineTests(unittest.TestCase):
    def test_matches_a_bangla_word_with_an_ending(self):
        self.assertEqual(train.keyword_topic("লাইব্রেরিতে যাব"), "library")

    def test_matches_only_the_start_of_a_word(self):
        self.assertEqual(train.keyword_topic("khali room"), "free_room")
        self.assertEqual(train.keyword_topic("mohi"), OUT_OF_SCOPE)

    def test_specific_topic_wins_over_the_general_one(self):
        self.assertEqual(train.keyword_topic("bus route dao"), "bus_route")

    def test_nothing_matched_is_out_of_scope(self):
        self.assertEqual(train.keyword_topic("xyz"), OUT_OF_SCOPE)

    def test_every_keyword_topic_is_a_real_topic(self):
        self.assertLessEqual({topic for topic, _ in train.KEYWORDS}, set(TOPICS))


class ThresholdTests(unittest.TestCase):
    truth = np.array(["a"] * 19 + ["b", "a"])
    predicted = np.array(["a"] * 19 + ["a", "b"])
    confidence = np.array([0.9] * 19 + [0.5, 0.4])

    def test_precision_counts_only_answered_messages(self):
        precision, coverage = train.answered_precision(
            self.truth, self.predicted, self.confidence, 0.6
        )
        self.assertEqual(precision, 1.0)
        self.assertAlmostEqual(coverage, 19 / 21)

    def test_declined_out_of_scope_is_not_an_answer(self):
        truth = np.array(["a", OUT_OF_SCOPE])
        predicted = np.array(["a", OUT_OF_SCOPE])
        precision, coverage = train.answered_precision(truth, predicted, np.array([0.9, 0.9]), 0.5)
        self.assertEqual((precision, coverage), (1.0, 0.5))

    def test_picks_the_lowest_threshold_that_meets_the_target(self):
        self.assertEqual(train.pick_threshold(self.truth, self.predicted, self.confidence), 0.5)

    def test_answers_nothing_when_the_target_cannot_be_met(self):
        truth = np.array(["a", "a"])
        predicted = np.array(["b", "b"])
        self.assertEqual(train.pick_threshold(truth, predicted, np.array([0.9, 0.8])), 1.0)


class PredictTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.models = tiny_models()

    def test_the_rule_settles_bangla_before_the_model(self):
        with mock.patch.object(self.models.language, "predict") as model:
            self.assertEqual(self.models.language_of("কোথায়"), "bangla")
        model.assert_not_called()

    def test_latin_text_goes_to_the_model(self):
        self.assertEqual(self.models.language_of("where is the library"), "english")
        self.assertEqual(self.models.language_of("kothay dao"), "banglish")

    def test_the_two_encodings_give_the_same_answer(self):
        text = f"লাইব্রেরি {BANGLA_WORD}"
        self.assertEqual(
            self.models.understand(unicodedata.normalize("NFC", text)),
            self.models.understand(unicodedata.normalize("NFD", text)),
        )

    def test_confidence_at_the_threshold_counts_as_confident(self):
        confidence = tiny_models(0.0).understand("library kothay")["confidence"]
        scores = self.models.intent.predict_proba(["library kothay"])[0]
        exact = float(scores.max())
        self.assertAlmostEqual(confidence, exact, places=3)
        self.assertTrue(tiny_models(exact).understand("library kothay")["confident"])
        self.assertFalse(tiny_models(exact + 0.01).understand("library kothay")["confident"])

    def saved(self, folder, **changes):
        """Write the files load() reads, with room to break one of them."""
        (folder / "embedder").mkdir()
        file = folder / "embedder" / predict.NETWORK_FILE
        file.write_bytes(b"network")
        notice = {
            **self.models.notice,
            "sklearn": sklearn.__version__,
            "embedder_sha256": predict.sha256(file),
            **changes.get("notice", {}),
        }
        duplicate = {
            **self.models.duplicates,
            "sklearn": sklearn.__version__,
            **changes.get("duplicates", {}),
        }
        joblib.dump(self.models.intent, folder / "intent.joblib")
        joblib.dump(self.models.language, folder / "language.joblib")
        joblib.dump(notice, folder / "notice.joblib")
        joblib.dump(duplicate, folder / "duplicates.joblib")
        run = {
            **self.models.run,
            "sklearn": sklearn.__version__,
            **changes.get("run", {}),
        }
        (folder / "run.json").write_text(json.dumps(run), "utf-8")

    def test_a_model_from_another_scikit_learn_is_refused(self):
        for broken in ("run", "notice", "duplicates"):
            with tempfile.TemporaryDirectory() as folder:
                folder = Path(folder)
                self.saved(folder, **{broken: {"sklearn": "0.0"}})
                with self.assertRaisesRegex(RuntimeError, "again"):
                    predict.load(folder)

    def test_the_vocabulary_loads_when_present(self):
        with tempfile.TemporaryDirectory() as folder:
            folder = Path(folder)
            self.saved(folder)
            with mock.patch.object(predict, "Network"):
                self.assertIsNone(predict.load(folder).speller)
                Speller({"library": 1}).save(folder / predict.VOCABULARY)
                speller = predict.load(folder).speller
            self.assertEqual(speller.word("libary"), "library")

    def test_a_notice_model_from_another_embedder_is_refused(self):
        with tempfile.TemporaryDirectory() as folder:
            folder = Path(folder)
            self.saved(folder, notice={"embedder_sha256": "old"})
            with self.assertRaisesRegex(RuntimeError, "train_notices.py --ship"):
                predict.load(folder)

    def test_a_saved_model_loads_and_answers_the_same(self):
        with tempfile.TemporaryDirectory() as folder:
            folder = Path(folder)
            self.saved(folder)
            with mock.patch.object(predict, "Network"):
                loaded = predict.load(folder)
            self.assertEqual(
                loaded.understand("ajker routine"),
                self.models.understand("ajker routine"),
            )

    def test_the_question_network_serves_only_when_its_folder_exists(self):
        with tempfile.TemporaryDirectory() as folder:
            folder = Path(folder)
            self.saved(folder)
            with mock.patch.object(predict, "Network") as network:
                network.return_value.meta = {"dataset_sha256": "abc"}
                self.assertIsNone(predict.load(folder).topics)
                (folder / "topics").mkdir()
                self.assertIsNotNone(predict.load(folder).topics)

    def test_a_network_from_other_data_than_tfidf_is_refused(self):
        with tempfile.TemporaryDirectory() as folder:
            folder = Path(folder)
            self.saved(folder)
            (folder / "topics").mkdir()
            with mock.patch.object(predict, "Network") as network:
                network.return_value.meta = {"dataset_sha256": "older"}
                with self.assertRaisesRegex(RuntimeError, "finetune.py --ship"):
                    predict.load(folder)

    def test_a_question_network_uses_its_own_threshold(self):
        network = mock.Mock(
            return_value=np.array([0.0, 50.0]),
            meta={"labels": ["library", "routine_today"], "threshold": 0.5},
        )
        models = dataclasses.replace(self.models, topics=network)
        result = models.understand("routine dao")
        self.assertEqual(result["topic"], "routine_today")
        self.assertTrue(result["confident"])
        network.meta["threshold"] = 0.9999
        self.assertFalse(models.understand("routine dao")["confident"])

    def test_the_served_scores_are_the_average_of_both_models(self):
        network = mock.Mock(
            return_value=np.array([0.0, 2.0]),
            meta={"labels": ["library", "routine_today"], "threshold": 0.5},
        )
        models = dataclasses.replace(self.models, topics=network)
        tfidf = self.models.intent.predict_proba(["library kothay"])[0]
        _, scores, _ = models.topic_scores("library kothay")
        np.testing.assert_allclose(
            scores, (tfidf + predict.softmax(np.array([0.0, 2.0]))) / 2
        )

    def test_the_average_matches_topics_by_name_not_by_position(self):
        network = mock.Mock(
            return_value=np.array([0.0, 0.0]),
            meta={"labels": ["routine_today", "library"], "threshold": 0.5},
        )
        models = dataclasses.replace(self.models, topics=network)
        self.assertEqual(models.understand("library kothay")["topic"], "library")

    def test_a_mistyped_word_is_read_as_the_known_word(self):
        models = dataclasses.replace(
            self.models, speller=Speller.from_texts(["where is the library"])
        )
        result = models.understand("Where is the libary")
        self.assertEqual(result["reading"], "where is the library")
        self.assertEqual(result["topic"], "library")
        self.assertEqual(result["language"], "english")

    def test_a_reading_the_model_is_less_sure_of_is_not_kept(self):
        # "library" is missing from this vocabulary, so the speller turns it into nonsense
        models = dataclasses.replace(self.models, speller=Speller({"librarx": 1}))
        self.assertEqual(models.speller("library kothay"), "librarx kothay")
        self.assertEqual(models.understand("library kothay")["reading"], "library kothay")

    def test_text_the_speller_leaves_alone_is_read_once(self):
        models = dataclasses.replace(self.models, speller=Speller({"library": 1}))
        with mock.patch.object(Models, "topic_scores", wraps=models.topic_scores) as read:
            models.understand("library kothay")
        read.assert_called_once()

    def test_a_question_network_reads_cleaned_text(self):
        network = mock.Mock(
            return_value=np.array([0.0, 5.0]),
            meta={"labels": ["library", "routine_today"], "threshold": 0.9},
        )
        models = dataclasses.replace(self.models, topics=network)
        models.understand(f"  THANK  {unicodedata.normalize('NFD', BANGLA_WORD)} ")
        network.assert_called_once_with(f"thank {BANGLA_WORD}")


class SpellingTests(unittest.TestCase):
    def setUp(self):
        self.speller = Speller.from_texts(
            ["transcript fee koto", "transcript lagbe", "ক্লাস কখন শুরু", "jabo"],
            keep={"jano"},
        )

    def test_each_kind_of_slip_is_put_back(self):
        for typed in ("transcrpt", "transcirpt", "transscript", "transcripr"):
            self.assertEqual(self.speller.word(typed), "transcript")
        self.assertEqual(self.speller("ক্লাশ কখন শুরু"), "ক্লাস কখন শুরু")

    def test_short_known_and_kept_words_stay(self):
        self.assertEqual(self.speller("fe koto"), "fe koto")  # too short to guess
        self.assertEqual(self.speller.word("jano"), "jano")  # real, one edit from jabo

    def test_numbers_and_words_with_nothing_near_stay(self):
        self.assertEqual(self.speller("CSE 58 batch"), "cse 58 batch")

    def test_two_edits_is_another_word(self):
        self.assertTrue(one_edit("ab", "ba"))
        self.assertFalse(one_edit("abxd", "aybd"))
        self.assertFalse(one_edit("same", "same"))

    def test_saved_it_keeps_only_the_kept_words_that_matter(self):
        speller = Speller({"jabo": 1}, keep={"jano", "hello"})
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / "vocabulary.json"
            speller.save(path)
            self.assertEqual(json.loads(path.read_text("utf-8"))["keep"], ["jano"])
            loaded = Speller.load(path, keep={"jaba"})
        self.assertEqual(loaded.word("jano"), "jano")
        self.assertEqual(loaded.word("jaba"), "jaba")
        self.assertEqual(loaded.word("jabi"), "jabo")


class ServiceTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.models = tiny_models()
        cls.patch = mock.patch.object(serve, "load", return_value=cls.models)
        cls.patch.start()
        cls.client_context = TestClient(serve.app)
        cls.client = cls.client_context.__enter__()

    @classmethod
    def tearDownClass(cls):
        cls.client_context.__exit__(None, None, None)
        cls.patch.stop()

    def post(self, body):
        return self.client.post("/understand", json=body)

    def test_it_listens_on_localhost_only(self):
        self.assertEqual(serve.HOST, "127.0.0.1")

    def test_health_says_which_model_is_running(self):
        response = self.client.get("/health")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["status"], "ok")
        self.assertEqual(response.json()["code_version"], "test")

    def test_understand_returns_the_full_answer(self):
        response = self.post({"text": "library kothay"})
        self.assertEqual(response.status_code, 200)
        answer = response.json()
        self.assertEqual(
            set(answer), {"language", "topic", "confidence", "confident", "reading"}
        )
        self.assertEqual(answer["topic"], "library")
        self.assertIn(answer["language"], STYLES)
        self.assertIsInstance(answer["confident"], bool)

    def test_the_longest_allowed_message_passes(self):
        self.assertEqual(self.post({"text": "a" * MAX_TEXT}).status_code, 200)

    def test_a_longer_message_is_refused(self):
        self.assertEqual(self.post({"text": "a" * (MAX_TEXT + 1)}).status_code, 422)

    def test_bad_input_is_refused(self):
        for body in ({"text": ""}, {"text": "   "}, {"text": 5}, {"message": "hi"}, {}):
            with self.subTest(body=body):
                self.assertEqual(self.post(body).status_code, 422)

    def test_the_service_keeps_its_models_warm(self):
        models = mock.Mock()
        calls = []

        def understand(text):
            calls.append(text)
            if len(calls) == 2:
                raise RuntimeError("once")

        models.understand.side_effect = understand
        with (
            mock.patch.object(serve, "load", return_value=models),
            mock.patch.object(serve, "WARM_EVERY_SECONDS", 0.01),
            mock.patch.object(serve.app.state, "models", None),  # the class's client's
            TestClient(serve.app),
        ):
            time.sleep(0.2)
        # The start's warm up, then the loop goes on past a failed one
        self.assertGreaterEqual(models.understand.call_count, 4)
        models.embed.assert_called_with("warm up", "query")

    def test_a_missing_model_stops_the_start(self):
        with mock.patch.object(serve, "load", side_effect=FileNotFoundError("run.json")):
            with self.assertRaises(FileNotFoundError):
                with TestClient(serve.app):
                    pass


def sheet_row(question="library kothay", topic="library", style="banglish", writer="A"):
    return {"question": question, "topic": topic, "language_style": style, "writer": writer}


def full_sheet():
    rows = []
    for topic in TOPICS:
        for i in range(evaluate.OUT_OF_SCOPE_QUESTIONS if topic == OUT_OF_SCOPE else evaluate.PER_TOPIC):
            rows.append(sheet_row(f"{topic} question {i}", topic, "english", "AB"[i % 2]))
    rows += [sheet_row("banglish extra", "library"), sheet_row("বাংলা প্রশ্ন", "library", "bangla")]
    return rows


class AudienceTests(unittest.TestCase):
    def test_one_department_in_the_title_is_the_audience(self):
        for title, expected in (
            ("CSE Mid Term Routine Spring 2021", "cse"),
            ("Summer Term Final Examination Routine of LLB", "law"),
            ("MBA Mid Term Routine Autumn 2018", "bba"),
            ("Mid-Term Examination Routine Dept. of SE", "swe"),
            ("B.A (Hons.) in English Mid Term Routine", "eng"),
            ("সিএসই বিভাগের পরীক্ষার রুটিন", "cse"),
        ):
            self.assertEqual(audience(title, "exam")["department"], expected, title)

    def test_two_departments_mean_no_audience(self):
        self.assertIsNone(audience("BBA and CSE routine", "exam")["department"])

    def test_a_notice_about_a_person_stays_for_everyone(self):
        title = "Appointment of Head of the Department of EEE"
        self.assertIsNone(audience(title, "general")["department"])

    def test_a_course_named_english_is_not_the_english_department(self):
        self.assertIsNone(audience("English Language Test", "exam")["department"])

    def test_batch_in_every_spelling(self):
        for title in ("CSE 58th batch exam", "Batch 58 exam", "৫৮ তম ব্যাচের পরীক্ষা"):
            self.assertEqual(audience(title, "exam")["batch"], "58", title)

    def test_no_batch_in_the_title_means_none(self):
        self.assertIsNone(audience("Final Examination 2026", "exam")["batch"])

    def test_a_year_is_not_a_batch(self):
        self.assertIsNone(audience("Routine for 2026 Batch", "exam")["batch"])
        self.assertIsNone(audience("Batch 2026 Routine", "exam")["batch"])
        self.assertIsNone(audience("২০২৬ ব্যাচের পরীক্ষা", "exam")["batch"])

    def test_two_batches_mean_no_batch(self):
        self.assertIsNone(audience("55th and 56th batch exam", "exam")["batch"])
        self.assertIsNone(audience("৫৫ ও ৫৬ ব্যাচের পরীক্ষা", "exam")["batch"])

    def test_only_addressed_categories_get_an_audience(self):
        for category in set(train_notices.CATEGORIES) - AUDIENCE_CATEGORIES:
            self.assertIsNone(audience("CSE 58th batch", category)["department"], category)
            self.assertIsNone(audience("CSE 58th batch", category)["batch"], category)


class DuplicateFeatureTests(unittest.TestCase):
    def test_a_short_post_of_a_long_notice_is_fully_contained(self):
        long = "all classes are suspended on the fifth because of the flood. offices stay open."
        self.assertEqual(duplicates.containment(long, long[:40]), 1.0)

    def test_one_department_word_lowers_containment(self):
        self.assertLess(
            duplicates.containment("cse mid term routine", "bba mid term routine"), 1.0
        )

    def test_a_different_date_gives_no_number_match(self):
        self.assertEqual(
            duplicates.same_numbers("closed on 15 august 2024", "closed on 16 july 2025"),
            0.0,
        )

    def test_a_post_with_fewer_numbers_can_still_match(self):
        self.assertEqual(
            duplicates.same_numbers("closed on 15 august", "closed on 15 august 2026"), 1.0
        )

    def test_no_numbers_at_all_says_nothing_against_a_match(self):
        self.assertEqual(duplicates.same_numbers("no digits", "none here"), 1.0)

    def test_bangla_digits_equal_latin_digits(self):
        self.assertEqual(duplicates.clean("১৫ আগস্ট"), "15 আগস্ট")

    def test_a_file_shortcode_is_not_text(self):
        self.assertEqual(duplicates.clean('notice [gview file="a.pdf"] end'), "notice end")

    def test_other_brackets_stay_as_text(self):
        self.assertEqual(duplicates.clean("[CSE] Routine"), "[cse] routine")

    def test_features_compare_cleaned_text(self):
        vectorizer = TfidfVectorizer(analyzer="char_wb", ngram_range=(2, 5)).fit(
            ["closed on 15 august", "closed on 15 august 2026"]
        )
        plain = duplicates.features(vectorizer, "closed on 15 august", "closed on 15 august")
        marked = duplicates.features(
            vectorizer, 'closed on ১৫ august [gview file="a.pdf"]', "closed on 15 august"
        )
        self.assertEqual(plain, marked)

    def test_two_departments_are_two_notices(self):
        for first, second in (
            ("EEE Midterm Examination Routine", "CSE Midterm Examination Routine"),
            ("MBA Mid Term Routine Autumn-2017", "BBA Mid Term Routine Autumn-2017"),
            ("Routine 2021 (Day)", "Routine 2021 (EVE)"),
            ("LL.B. Mid Term Routine", "LL.M. Mid Term Routine"),
            ("[CSE] Mid Term Routine", "[BBA] Mid Term Routine"),
            ("সিএসই বিভাগের রুটিন", "বিবিএ বিভাগের রুটিন"),
        ):
            self.assertTrue(duplicates.different_audience(first, second), first)

    def test_the_same_department_can_be_one_notice(self):
        self.assertFalse(
            duplicates.different_audience("CSE Routine Spring", "CSE Routine, Spring term")
        )

    def test_a_post_naming_nobody_can_still_match(self):
        self.assertFalse(duplicates.different_audience("Mid Term Routine", "CSE Mid Term Routine"))

    def test_only_the_opening_decides_the_audience(self):
        tail = "x " * 100
        self.assertFalse(
            duplicates.different_audience(f"Routine {tail} CSE", f"Routine {tail} BBA")
        )


class NoticeTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.models = tiny_models()

    def test_a_notice_gets_a_category(self):
        result = self.models.read_notice("Holiday on the occasion of Durga Puja", None)
        self.assertEqual(result["category"], "holiday")

    def test_low_confidence_becomes_general(self):
        models = dataclasses.replace(
            self.models, notice={**self.models.notice, "threshold": 1.1}
        )
        result = models.read_notice("Holiday on the occasion of Durga Puja", None)
        self.assertEqual(result["category"], "general")

    def test_a_category_from_the_source_skips_the_model(self):
        result = self.models.read_notice("Holiday Notice", None, "exam")
        self.assertEqual((result["category"], result["confidence"]), ("exam", None))

    def test_audience_follows_the_final_category(self):
        result = self.models.read_notice("CSE Mid Term Routine", None, "exam")
        self.assertEqual(result["department"], "cse")
        result = self.models.read_notice("CSE Mid Term Routine", None, "general")
        self.assertIsNone(result["department"])

    def test_the_closest_candidate_above_the_threshold_wins(self):
        result = self.models.same_notice(
            {"title": "All classes are suspended on 5 November", "body": None},
            [
                {"id": "other", "title": "CSE Mid Term Routine", "body": None},
                {
                    "id": "same",
                    "title": "All classes are suspended on 5 November",
                    "body": None,
                },
            ],
        )
        self.assertEqual(result["id"], "same")

    def test_no_candidate_above_the_threshold_means_no_match(self):
        result = self.models.same_notice(
            {"title": "All classes are suspended on 5 November", "body": None},
            [{"id": "other", "title": "CSE Mid Term Routine 2021", "body": None}],
        )
        self.assertIsNone(result["id"])

    def test_the_saved_threshold_decides_a_match(self):
        same = {"title": "All classes are suspended on 5 November", "body": None}
        strict = dataclasses.replace(
            self.models, duplicates={**self.models.duplicates, "threshold": 0.9999}
        )
        self.assertIsNone(strict.same_notice(same, [{"id": "a", **same}])["id"])

    def test_a_different_audience_never_reaches_the_model(self):
        models = dataclasses.replace(
            self.models, duplicates={**self.models.duplicates, "threshold": 0.0}
        )
        result = models.same_notice(
            {"title": "CSE Mid Term Routine", "body": None},
            [{"id": "bba", "title": "BBA Mid Term Routine", "body": None}],
        )
        self.assertEqual(result, {"id": None, "score": 0.0})

    def test_a_long_notice_is_compared_as_the_trainer_saw_it(self):
        seen = []
        real = predict.features

        def spy(vectorizer, a, b):
            seen.append((len(a), len(b)))
            return real(vectorizer, a, b)

        body = "x" * 9000
        with mock.patch.object(predict, "features", spy):
            self.models.same_notice(
                {"title": "T", "body": body}, [{"id": "a", "title": "T", "body": body}]
            )
        self.assertEqual(seen, [(1500, 1500)])

    def test_query_and_passage_are_embedded_differently(self):
        self.assertEqual(self.models.embed("library", "query"), [0.5, 0.5, 0.0])
        self.assertEqual(self.models.embed("library", "passage"), [0.0, 0.0, 1.0])


class NewRouteTests(unittest.TestCase):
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

    def test_notice_route(self):
        response = self.client.post("/notice", json={"title": "Holiday Notice for Eid"})
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["category"], "holiday")

    def test_a_category_from_the_source_reaches_the_reader(self):
        response = self.client.post(
            "/notice", json={"title": "Holiday Notice", "category": "exam"}
        )
        self.assertEqual(response.json()["category"], "exam")

    def test_a_refusal_never_repeats_the_input(self):
        response = self.client.post("/understand", json={"text": "x" * (MAX_TEXT + 1)})
        self.assertEqual(response.status_code, 422)
        self.assertNotIn("xxx", response.text)

    def test_a_broken_character_is_refused_not_a_crash(self):
        response = self.client.post(
            "/understand",
            content=b'{"text": "hello \\ud800 world"}',
            headers={"Content-Type": "application/json"},
        )
        self.assertEqual(response.status_code, 422)

    def test_a_candidate_id_has_a_limit(self):
        response = self.client.post(
            "/duplicate",
            json={
                "notice": {"title": "Notice"},
                "candidates": [{"id": "x" * 65, "title": "Notice"}],
            },
        )
        self.assertEqual(response.status_code, 422)

    def test_an_unknown_category_is_refused(self):
        response = self.client.post(
            "/notice", json={"title": "Notice", "category": "gossip"}
        )
        self.assertEqual(response.status_code, 422)

    def test_a_blank_title_is_refused(self):
        self.assertEqual(self.client.post("/notice", json={"title": "  "}).status_code, 422)

    def test_a_body_over_the_limit_is_refused(self):
        response = self.client.post(
            "/notice", json={"title": "Notice", "body": "x" * (serve.MAX_BODY + 1)}
        )
        self.assertEqual(response.status_code, 422)

    def test_duplicate_route(self):
        response = self.client.post(
            "/duplicate",
            json={
                "notice": {"title": "CSE Mid Term Routine"},
                "candidates": [{"id": "1", "title": "CSE Mid Term Routine"}],
            },
        )
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["id"], "1")

    def test_duplicate_needs_a_candidate(self):
        response = self.client.post(
            "/duplicate", json={"notice": {"title": "Notice"}, "candidates": []}
        )
        self.assertEqual(response.status_code, 422)

    def test_too_many_candidates_are_refused(self):
        candidates = [
            {"id": str(i), "title": "Notice"} for i in range(serve.MAX_CANDIDATES + 1)
        ]
        response = self.client.post(
            "/duplicate", json={"notice": {"title": "Notice"}, "candidates": candidates}
        )
        self.assertEqual(response.status_code, 422)

    def test_embed_route(self):
        response = self.client.post("/embed", json={"text": "fee koto", "kind": "query"})
        self.assertEqual(response.json()["vector"], [0.5, 0.5, 0.0])

    def test_lines_route(self):
        answer = "Fees:\n• Normal: 1,000\n• Urgent: 1,500\n• Other: 2,000\n• Late: 500"
        response = self.client.post(
            "/lines", json={"question": "urgent hole?", "texts": [answer]}
        )
        self.assertEqual(response.json(), {"lines": [2], "follows": True})

    def test_lines_take_one_to_three_texts(self):
        for texts in ([], ["a", "b", "c", "d"]):
            response = self.client.post("/lines", json={"question": "q", "texts": texts})
            self.assertEqual(response.status_code, 422)

    def test_embed_needs_a_known_kind(self):
        response = self.client.post("/embed", json={"text": "fee", "kind": "other"})
        self.assertEqual(response.status_code, 422)

    def test_health_says_which_question_model_serves(self):
        self.assertEqual(self.client.get("/health").json()["question_model"], "tfidf")

    def test_health_names_both_models_when_a_network_serves(self):
        network = mock.Mock(
            meta={"code_version": "n", "dataset_sha256": "abc", "created": "now"}
        )
        served = dataclasses.replace(serve.app.state.models, topics=network)
        with mock.patch.object(serve.app.state, "models", served):
            self.assertEqual(
                self.client.get("/health").json()["question_model"], "transformer + tfidf"
            )


class SheetTests(unittest.TestCase):
    def test_a_clean_row_has_no_problems(self):
        self.assertEqual(evaluate.problems([sheet_row()]), [])

    def test_mistakes_are_named_with_their_line(self):
        cases = {
            "unknown topic": sheet_row(topic="libary"),
            "unknown language_style": sheet_row(style="hindi"),
            "does not match the script": sheet_row(style="bangla"),
            "writer must be": sheet_row(writer="Rifat"),
            "1 to 500": sheet_row(question=""),
        }
        for message, row in cases.items():
            with self.subTest(message=message):
                self.assertIn(message, evaluate.problems([row])[0])
                self.assertIn("line 2", evaluate.problems([row])[0])

    def test_bangla_text_marked_english_is_caught(self):
        found = evaluate.problems([sheet_row(question="কোথায়", style="english")])
        self.assertIn("does not match the script", found[0])

    def test_the_same_question_twice_is_caught_across_encodings(self):
        rows = [
            sheet_row(unicodedata.normalize("NFC", BANGLA_WORD), style="bangla"),
            sheet_row(unicodedata.normalize("NFD", BANGLA_WORD), style="bangla"),
        ]
        self.assertIn("same question as line 2", evaluate.problems(rows)[0])

    def test_a_full_sheet_has_no_gaps(self):
        self.assertEqual(evaluate.coverage_gaps(full_sheet()), [])

    def test_gaps_are_listed(self):
        rows = [r for r in full_sheet() if r["topic"] != OUT_OF_SCOPE]
        self.assertIn("out_of_scope: 0 of 20 questions", evaluate.coverage_gaps(rows))

    def test_a_topic_needs_two_writers(self):
        rows = [{**r, "writer": "A"} if r["topic"] == "fees" else r for r in full_sheet()]
        self.assertIn("fees: 1 writer, needs 2", evaluate.coverage_gaps(rows))

    def test_the_range_widens_with_fewer_questions(self):
        few, many = evaluate.wilson(9, 10), evaluate.wilson(90, 100)
        self.assertLess(few[0], many[0])
        self.assertGreater(few[1], many[1])
        self.assertEqual(evaluate.wilson(0, 0), (0.0, 0.0))


class LockTests(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.folder = Path(folder.name)
        self.sheet = self.folder / "test_questions.csv"
        self.lock = self.folder / "test_questions.sha256"
        self.write(full_sheet())
        self.models = tiny_models()
        for patch in (
            mock.patch.object(evaluate, "TEST_SET", self.sheet),
            mock.patch.object(evaluate, "LOCK", self.lock),
            mock.patch.object(evaluate, "STAND_IN", self.folder / "standin.csv"),
            mock.patch.object(evaluate, "DATASET", self.folder / "questions.jsonl"),
            mock.patch.object(evaluate, "GENERATED", self.folder),
            mock.patch.object(evaluate, "load", lambda: self.models),
            mock.patch.object(train, "TEST_SET", self.sheet),
        ):
            patch.start()
            self.addCleanup(patch.stop)

    def write(self, rows):
        with self.sheet.open("w", encoding="utf-8", newline="") as out:
            writer = csv.DictWriter(out, evaluate.COLUMNS)
            writer.writeheader()
            writer.writerows(rows)

    def run_main(self, *args):
        with mock.patch("sys.argv", ["evaluate.py", *args]), mock.patch("builtins.print"):
            evaluate.main()

    def trained_after_the_lock(self):
        self.models.run["test_set_sha256"] = train.sha256(self.sheet)

    def test_scoring_needs_a_lock(self):
        with self.assertRaisesRegex(SystemExit, "not locked yet"):
            self.run_main()

    def test_a_sheet_with_gaps_cannot_be_locked(self):
        self.write([sheet_row()])
        with self.assertRaisesRegex(SystemExit, "of 5 questions"):
            self.run_main("--lock")
        self.assertFalse(self.lock.exists())

    def test_a_sheet_with_mistakes_cannot_be_locked(self):
        self.write(full_sheet() + [sheet_row(topic="libary")])
        with self.assertRaisesRegex(SystemExit, "unknown topic"):
            self.run_main("--lock")

    def test_an_edit_after_the_lock_is_refused(self):
        self.run_main("--lock")
        self.write(full_sheet() + [sheet_row("one more question", "library")])
        self.trained_after_the_lock()
        with self.assertRaisesRegex(SystemExit, "changed after it was locked"):
            self.run_main()

    def test_a_changed_sheet_cannot_be_locked_over_the_old_lock(self):
        self.run_main("--lock")
        self.write(full_sheet() + [sheet_row("one more question", "library")])
        with self.assertRaisesRegex(SystemExit, "differs from the locked one"):
            self.run_main("--lock")

    def test_a_deliberate_extension_can_relock(self):
        self.run_main("--lock")
        self.write(full_sheet() + [sheet_row("one more question", "library")])
        self.run_main("--relock")
        self.assertEqual(self.lock.read_text("utf-8").strip(), train.sha256(self.sheet))

    def test_locking_the_same_sheet_again_is_harmless(self):
        self.run_main("--lock")
        self.run_main("--lock")

    def test_a_network_from_before_the_lock_is_refused(self):
        self.run_main("--lock")
        self.trained_after_the_lock()
        network = mock.Mock(meta={"test_set_sha256": "older"})
        self.models = dataclasses.replace(self.models, topics=network)
        with self.assertRaisesRegex(SystemExit, "finetune.py --ship"):
            self.run_main()

    def test_a_model_from_before_the_lock_is_refused(self):
        self.run_main("--lock")
        self.models.run["test_set_sha256"] = "older"
        with self.assertRaisesRegex(SystemExit, "trained before the lock"):
            self.run_main()

    def test_the_whole_path_writes_a_report(self):
        self.run_main("--lock")
        self.trained_after_the_lock()
        self.run_main()
        report = json.loads((self.folder / "test-report.json").read_text("utf-8"))
        self.assertEqual(report["models"]["tfidf_lr"]["overall"]["n"], len(full_sheet()))

    def test_check_shows_no_scores(self):
        with mock.patch("sys.argv", ["evaluate.py", "--check"]), mock.patch("builtins.print") as out:
            evaluate.main()
        printed = " ".join(str(call) for call in out.call_args_list)
        self.assertNotIn("%", printed)

    def test_a_test_question_leaves_the_training_rows(self):
        rows = [{"text": "Library  KOTHAY"}, {"text": "keep this"}]
        self.write([sheet_row("library kothay")])
        self.assertEqual(train.without_test_questions(rows), [{"text": "keep this"}])

    def test_a_sheet_saved_by_excel_or_sheets_still_reads(self):
        header = ",".join(evaluate.COLUMNS)
        self.sheet.write_text(f"﻿{header}\nlibrary kothay,library,banglish,A\n", "utf-8")
        self.assertEqual(evaluate.read_sheet(self.sheet), [sheet_row()])

    def stand_in(self, questions, trained=()):
        with evaluate.STAND_IN.open("w", encoding="utf-8", newline="") as out:
            writer = csv.DictWriter(out, evaluate.COLUMNS)
            writer.writeheader()
            writer.writerows(sheet_row(q, writer="S") for q in questions)
        evaluate.DATASET.write_text(
            "".join(json.dumps({"text": text}) + "\n" for text in trained), "utf-8"
        )
        with mock.patch("sys.argv", ["evaluate.py", "--stand-in"]):
            with mock.patch("builtins.print") as out:
                evaluate.main()
        return " ".join(str(call) for call in out.call_args_list)

    def test_a_stand_in_gives_no_target_verdicts(self):
        printed = self.stand_in(["library kothay"])
        self.assertIn("Not the real test set", printed)
        for word in ("Targets", "pass", "FAIL", "AI-QST"):
            self.assertNotIn(word, printed)

    def test_a_stand_in_never_touches_the_real_results(self):
        self.stand_in(["library kothay"])
        self.assertFalse(self.lock.exists())
        self.assertFalse((self.folder / "test-report.json").exists())
        self.assertTrue((self.folder / "standin-report.json").exists())

    def test_a_stand_in_leaves_out_exact_training_matches(self):
        printed = self.stand_in(["library kothay", "library koi"], ["Library  KOTHAY"])
        self.assertIn("Left out 1 of 2", printed)
        report = json.loads((self.folder / "standin-report.json").read_text("utf-8"))
        self.assertEqual(report["models"]["tfidf_lr"]["overall"]["n"], 1)

    def test_the_real_sheet_refuses_the_stand_in_writer(self):
        self.assertIn("writer must be", evaluate.problems([sheet_row(writer="S")])[0])


class ScoreTests(unittest.TestCase):
    def report(self, rows, answers):
        models = mock.Mock()
        models.run = {"majority_topic": "library"}
        models.understand.side_effect = answers
        models.intent.predict.return_value = ["library"]
        models.topics = None
        return evaluate.score(rows, models)

    def answer(self, topic, confident=True, language="banglish"):
        return {"topic": topic, "confident": confident, "language": language, "confidence": 0.9}

    def test_low_confidence_counts_as_declined(self):
        rows = [sheet_row("a", OUT_OF_SCOPE), sheet_row("b", OUT_OF_SCOPE), sheet_row("c", OUT_OF_SCOPE)]
        report = self.report(
            rows,
            [self.answer(OUT_OF_SCOPE), self.answer("fees", confident=False), self.answer("fees")],
        )
        self.assertAlmostEqual(report["out_of_scope_declined"]["score"], 2 / 3)

    def test_an_unsure_wrong_answer_does_not_hurt_precision(self):
        rows = [sheet_row("a", "library"), sheet_row("b", "library")]
        report = self.report(rows, [self.answer("library"), self.answer("fees", confident=False)])
        self.assertEqual(report["answered"]["score"], 1.0)
        self.assertEqual(report["answered_share"], 0.5)

    def test_a_confident_wrong_answer_does(self):
        rows = [sheet_row("a", "library"), sheet_row("b", "library")]
        report = self.report(rows, [self.answer("library"), self.answer("fees")])
        self.assertEqual(report["answered"]["score"], 0.5)

    def test_styles_are_scored_apart(self):
        rows = [sheet_row("a"), sheet_row("বাংলা", style="bangla")]
        report = self.report(rows, [self.answer("library"), self.answer("fees", language="bangla")])
        slices = report["models"]["served"]
        self.assertEqual(slices["banglish"]["score"], 1.0)
        self.assertEqual(slices["bangla"]["score"], 0.0)

    def test_a_confident_out_of_scope_reply_is_not_an_answer(self):
        rows = [sheet_row("a", OUT_OF_SCOPE), sheet_row("b", "library")]
        report = self.report(rows, [self.answer(OUT_OF_SCOPE), self.answer("library")])
        self.assertEqual(report["answered"]["n"], 1)

    def targets(self, overall=0.95, bangla=0.95, latin=0.99):
        def result(score):
            return {"score": score, "n": 100, "low": 0, "high": 1}

        slices = {
            "overall": result(overall),
            "banglish": result(0.95),
            "bangla": result(bangla),
            "english": result(0.95),
        }
        return {
            "network_serves": False,
            "models": {
                "majority": {"overall": result(0.1)},
                "keywords": {"overall": result(0.5)},
                "tfidf_lr": slices,
                "served": slices,
            },
            "answered": result(0.96),
            "out_of_scope_declined": result(0.95),
            "language": result(0.999),
            "language_latin_only": result(latin),
            "language_majority_baseline": result(0.5),
        }

    def verdicts(self, report):
        with mock.patch("builtins.print") as shown:
            evaluate.show_targets(report)
        return [str(call.args[0]) for call in shown.call_args_list]

    def test_a_weak_style_fails_the_style_target(self):
        lines = self.verdicts(self.targets(bangla=0.84))
        self.assertTrue(any("FAIL  AI-QST-01 each style" in line for line in lines))

    def test_a_score_exactly_at_a_target_passes(self):
        lines = self.verdicts(self.targets(overall=0.90))
        self.assertTrue(any("pass  AI-QST-01 overall" in line for line in lines))

    def test_targets_match_the_requirements(self):
        self.assertEqual(
            evaluate.TARGETS,
            {
                "AI-QST-01 overall": 0.90,
                "AI-QST-01 each style": 0.85,
                "AI-QST-02 answered correctly": 0.95,
                "AI-QST-03 out of scope declined": 0.90,
                "AI-LNG-01 language style": 0.97,
            },
        )

    def test_language_is_judged_on_latin_text_only(self):
        lines = self.verdicts(self.targets(latin=0.90))
        self.assertTrue(any("FAIL  AI-LNG-01" in line for line in lines))

    def test_the_replacement_rule_is_silent_while_tfidf_serves(self):
        lines = self.verdicts(self.targets())
        self.assertFalse(any("AI-GEN-03" in line for line in lines))

    def test_the_replacement_rule_judges_a_serving_network(self):
        report = self.targets()
        report["network_serves"] = True
        lines = self.verdicts(report)
        self.assertTrue(any("FAIL  AI-GEN-03" in line for line in lines))

    def test_the_baseline_is_scored_beside_the_served_model(self):
        rows = [sheet_row("a"), sheet_row("b", "fees")]
        report = self.report(rows, [self.answer("library"), self.answer("fees")])
        self.assertEqual(report["models"]["served"]["overall"]["score"], 1.0)
        self.assertEqual(report["models"]["tfidf_lr"]["overall"]["score"], 0.5)

    def slices(self, overall, banglish, bangla, english):
        return {
            "overall": {"score": overall},
            "banglish": {"score": banglish},
            "bangla": {"score": bangla},
            "english": {"score": english},
        }

    def test_a_new_model_needs_a_better_overall_score(self):
        same = self.slices(0.8, 0.8, 0.8, 0.8)
        self.assertFalse(evaluate.replaces_baseline(same, same))

    def test_one_worse_style_blocks_a_new_model(self):
        new = self.slices(0.9, 0.7, 0.99, 0.99)
        old = self.slices(0.8, 0.8, 0.8, 0.8)
        self.assertFalse(evaluate.replaces_baseline(new, old))

    def test_better_everywhere_replaces_the_baseline(self):
        new = self.slices(0.9, 0.85, 0.9, 0.9)
        old = self.slices(0.8, 0.8, 0.8, 0.8)
        self.assertTrue(evaluate.replaces_baseline(new, old))

    def test_latin_only_language_score_leaves_bangla_out(self):
        rows = [sheet_row("a"), sheet_row("বাংলা", style="bangla")]
        report = self.report(
            rows, [self.answer("library", language="english"), self.answer("library", language="bangla")]
        )
        self.assertEqual(report["language"]["score"], 0.5)
        self.assertEqual(report["language_latin_only"]["score"], 0.0)


if __name__ == "__main__":
    unittest.main()
