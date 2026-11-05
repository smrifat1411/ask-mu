"""Run with: uv run python -m unittest

These fit a tiny model of their own, so they need no training run.
"""

import csv
import json
import random
import tempfile
import unicodedata
import unittest
from pathlib import Path
from unittest import mock

import joblib
import numpy as np
import sklearn
from fastapi.testclient import TestClient

import evaluate
import generate
import predict
import serve
import train
from predict import Models
from text import MAX_TEXT, OUT_OF_SCOPE, STYLES, TOPICS, is_bangla, normalize

BANGLA_WORD = "কোথায়"  # holds a letter with two valid encodings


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

    def test_a_model_from_another_scikit_learn_is_refused(self):
        with tempfile.TemporaryDirectory() as folder:
            folder = Path(folder)
            (folder / "run.json").write_text(json.dumps({"sklearn": "0.0"}), "utf-8")
            with self.assertRaisesRegex(RuntimeError, "Run train.py again"):
                predict.load(folder)

    def test_a_saved_model_loads_and_answers_the_same(self):
        with tempfile.TemporaryDirectory() as folder:
            folder = Path(folder)
            joblib.dump(self.models.intent, folder / "intent.joblib")
            joblib.dump(self.models.language, folder / "language.joblib")
            run = {**self.models.run, "sklearn": sklearn.__version__}
            (folder / "run.json").write_text(json.dumps(run), "utf-8")
            self.assertEqual(
                predict.load(folder).understand("ajker routine"),
                self.models.understand("ajker routine"),
            )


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
        self.assertEqual(set(answer), {"language", "topic", "confidence", "confident"})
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
        slices = report["models"]["tfidf_lr"]
        self.assertEqual(slices["banglish"]["score"], 1.0)
        self.assertEqual(slices["bangla"]["score"], 0.0)

    def test_latin_only_language_score_leaves_bangla_out(self):
        rows = [sheet_row("a"), sheet_row("বাংলা", style="bangla")]
        report = self.report(
            rows, [self.answer("library", language="english"), self.answer("library", language="bangla")]
        )
        self.assertEqual(report["language"]["score"], 0.5)
        self.assertEqual(report["language_latin_only"]["score"], 0.0)


if __name__ == "__main__":
    unittest.main()
