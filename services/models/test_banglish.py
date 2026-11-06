"""Run with: uv run python -m unittest

AI-LNG-02 is the point of these tests: a number, date or link must never change.
They need no training run. Tests that read the trained files skip when those are absent,
and tests of the training script skip without PyTorch.
"""

import contextlib
import dataclasses
import io
import json
import random
import re
import tempfile
import unicodedata
import unittest
from importlib.util import find_spec
from pathlib import Path
from unittest import mock

import numpy as np
import sklearn
from fastapi.testclient import TestClient

import banglish
import predict
import serve
from banglish import (
    BEAM,
    END,
    FIRST_LETTER,
    MAX_WORD,
    MONTHS,
    PADDING,
    SPELLINGS,
    START,
    Romanizer,
    clean,
    edit_distance,
    read_lexicon,
    rule_based,
    score,
    to_banglish,
)
from test_models import tiny_models
from text import BANGLA_SCRIPT

CONTENT = Path(__file__).parents[1] / "collectors" / "content"
SHIPPED = predict.GENERATED / "banglish"
LEXICON = predict.GENERATED / "dakshina" / "bn.translit.sampled.test.tsv"
HAS_MODEL = all((SHIPPED / name).exists() for name in banglish.FILES)
HAS_TORCH = find_spec("torch") is not None
BANGLA_DIGITS = str.maketrans("০১২৩৪৫৬৭৮৯", "0123456789")
MAX_BANGLISH = serve.MAX_PASSAGE

WORDS = (
    "ভর্তি ফি বৃত্তি পরীক্ষা নোটিশ ক্লাস শিক্ষার্থী বিশ্ববিদ্যালয় কোথায় আবেদন "
    "অফিস বিভাগ টাকা শেষ তারিখ সেমিস্টার ফলাফল গ্রন্থাগার যোগাযোগ করুন"
).split()
# (what the Bangla text holds, what the Banglish text must hold)
FIGURES = [
    ("৫,০০০", "5,000"),
    ("5,000", "5,000"),
    ("১২.৫", "12.5"),
    ("12.5", "12.5"),
    ("১,৫০,০০০", "1,50,000"),
    ("১০০%", "100%"),
    ("৩.৫০", "3.50"),
    ("০১৭১২৩৪৫৬৭৮", "01712345678"),
    ("+৮৮০ ১৭১২-৩৪৫৬৭৮", "+880 1712-345678"),
    ("৳১৫,০০০", "Tk15,000"),
    ("১2৩", "123"),
]
DATES = [
    ("১৫/০৩/২০২৬", "15/03/2026"),
    ("15/03/2026", "15/03/2026"),
    ("২০২৬-০৩-১৫", "2026-03-15"),
    ("2026-03-15", "2026-03-15"),
    ("১৫ মার্চ ২০২৬", "15 March 2026"),
    ("15 March 2026", "15 March 2026"),
    ("৩১ জানুয়ারি ২০২৭", "31 January 2027"),
    ("২০২৬-২৭", "2026-27"),
    ("১০:৩০", "10:30"),
]
EMAILS = [
    "admission@metrouni.edu.bd",
    "info@metrouni.edu.bd",
    "vc.office+2026@metrouni.edu.bd",
]
LINKS = [
    "https://metrouni.edu.bd/sites/admission/undergraduate",
    "https://metrouni.edu.bd/sites/policies-regulations/payment-instruction?term=2026&x=1#fee",
    "http://metrouni.edu.bd/",
    "www.metrouni.edu.bd",
    "metrouni.edu.bd/sites/admission",
]
LATIN = ["CSE", "BBA", "Google", "Wi-Fi", "GPA", "Metropolitan"]
ENDINGS = ["", "তে", "-তে", "-এ", "-এর", "।", " ।", ",", "ই"]
SEPARATORS = [" ", " ", " ", "\n", "\n• ", "\n\n", "। "]


def sentence(chance):
    """A Bangla text mixed with facts, and the facts in the order they must come out."""
    text, facts = [], []
    for _ in range(chance.randint(5, 25)):
        kind = chance.choice("wwwfdelt")
        if kind == "w":
            text.append(chance.choice(WORDS))
        else:
            source, fact = {
                "f": lambda: chance.choice(FIGURES),
                "d": lambda: chance.choice(DATES),
                "e": lambda: (chance.choice(EMAILS),) * 2,
                "l": lambda: (chance.choice(LINKS),) * 2,
                "t": lambda: (chance.choice(LATIN),) * 2,
            }[kind]()
            ending = chance.choice(ENDINGS)
            # Straight after a slash, Bangla reads as a path. That has its own test below
            text.append(source + (" " + ending if source[-1] == "/" else ending))
            facts.append(fact)
        text.append(chance.choice(SEPARATORS))
    return "".join(text), facts


def hostile(word):
    """A model at its worst: the same wrong word whatever it reads."""
    return "zzz"


def assert_facts_survive(test, text, facts, output):
    start = 0
    for fact in facts:
        found = output.find(fact, start)
        test.assertGreaterEqual(found, 0, f"{fact!r} changed in {output!r}")
        start = found + len(fact)
    test.assertEqual(
        re.findall(r"\d+", output), re.findall(r"\d+", text.translate(BANGLA_DIGITS))
    )
    test.assertEqual(output.count("\n"), text.count("\n"))
    test.assertEqual(output.count("•"), text.count("•"))
    test.assertIsNone(BANGLA_SCRIPT.search(output), output)
    test.assertNotIn("।", output)


class RuleTests(unittest.TestCase):
    def test_vowel_signs(self):
        for word, expected in {
            "কা": "ka",
            "কি": "ki",
            "কী": "ki",
            "কু": "ku",
            "কূ": "ku",
            "কৃ": "kri",
            "কে": "ke",
            "কৈ": "koi",
            "কো": "ko",
            "কৌ": "kou",
        }.items():
            self.assertEqual(rule_based(word), expected)

    def test_the_unwritten_vowel(self):
        for word, expected in {
            "কলম": "kolom",  # spoken inside a word, silent at the end
            "ন": "no",  # a word of one letter still sounds
            "ছন্দ": "chondo",  # spoken after a conjunct at the end
            "করলাম": "korlam",  # dropped before a letter with its own vowel
            "এবং": "ebong",
        }.items():
            self.assertEqual(rule_based(word), expected)

    def test_conjuncts(self):
        for word, expected in {
            "ক্লাস": "klas",
            "পরীক্ষা": "porikkha",
            "জ্ঞান": "gyan",
            "ব্যাগ": "byag",
            "বিশ্বাস": "bishwas",
            "ভর্তি": "vorti",
        }.items():
            self.assertEqual(rule_based(word), expected)

    def test_the_dotted_letters(self):
        self.assertEqual(rule_based("বড়"), "bor")
        self.assertEqual(rule_based("কোথায়"), "kothay")

    def test_both_encodings_give_one_answer(self):
        for form in ("NFC", "NFD"):
            self.assertEqual(
                rule_based(unicodedata.normalize(form, "কোথায়")), "kothay"
            )
        self.assertEqual(rule_based("কোথায়"), "kothay")  # one code point

    def test_only_latin_letters_come_out_for_any_code_point(self):
        for code in range(0x0980, 0x0A00):
            for word in (chr(code), f"ক{chr(code)}", f"{chr(code)}়", f"ক্{chr(code)}"):
                with self.subTest(word=ascii(word)):
                    self.assertRegex(rule_based(word), "^[a-z]*$")


class ConversionTests(unittest.TestCase):
    def test_text_with_no_bangla_is_returned_as_it_is(self):
        text = (
            "Mid term 2026-03-15, see https://metrouni.edu.bd (Room 301)\n• fee: 5,000"
        )
        self.assertEqual(to_banglish(text), text)

    def test_digits_change_one_for_one(self):
        self.assertEqual(to_banglish("০১২৩৪৫৬৭৮৯"), "0123456789")

    def test_the_danda_becomes_a_full_stop(self):
        self.assertEqual(to_banglish("২০২৬।"), "2026.")
        self.assertEqual(to_banglish("২০২৬॥"), "2026.")
        self.assertEqual(to_banglish("২০২৬৷"), "2026.")

    def test_the_taka_sign_keeps_its_figure(self):
        self.assertEqual(to_banglish("৳১৫,০০০"), "Tk15,000")

    def test_a_month_comes_from_the_table_not_the_model(self):
        for word, month in MONTHS.items():
            with self.subTest(month=month):
                self.assertEqual(
                    to_banglish(f"১৫ {word} ২০২৬", hostile), f"15 {month} 2026"
                )

    def test_a_month_in_either_encoding(self):
        for form in ("NFC", "NFD"):
            text = unicodedata.normalize(form, "ফেব্রুয়ারি")
            self.assertEqual(to_banglish(text, hostile), "February")

    def test_a_fixed_spelling_comes_before_the_model(self):
        self.assertEqual(to_banglish("সময় অনুযায়ী", hostile), "somoy onujayi")

    def test_a_title_keeps_its_english_form(self):
        self.assertEqual(
            to_banglish("ড. মো. রহিম", lambda word: "rohim"), "Dr. Md. rohim"
        )

    def test_a_longer_word_does_not_take_a_fixed_spelling(self):
        self.assertEqual(to_banglish("সময়সূচি", hostile), "zzz")

    @unittest.skipUnless(LEXICON.exists(), "needs train_banglish.py --download")
    def test_no_fixed_spelling_is_a_test_word_so_the_test_score_holds(self):
        tested = read_lexicon(LEXICON)
        self.assertEqual(set(SPELLINGS) - set(MONTHS) & set(tested), set())

    def test_only_a_bangla_word_reaches_the_model(self):
        seen = []

        def spy(word):
            seen.append(word)
            return "x"

        to_banglish("CSE ফি ৫,০০০ টাকা https://a.bd/x info@a.bd।\n• 15 March শেষ", spy)
        self.assertEqual(seen, ["ফি", "টাকা", "শেষ"])

    def test_the_model_reads_clean_words(self):
        seen = []
        to_banglish("র\u200d্যাব দে\u09df", lambda word: seen.append(word) or "x")
        self.assertEqual(seen, [clean("র্যাব"), clean("দেয়")])

    def test_line_breaks_bullets_and_spacing_stay(self):
        text = "\n• ফি\r\n\t• টাকা  শেষ\n\n"
        self.assertEqual(to_banglish(text, hostile), "\n• zzz\r\n\t• zzz  zzz\n\n")

    def test_latin_inside_a_word_stays(self):
        self.assertEqual(to_banglish("CSE-এর", lambda word: "er"), "CSE-er")

    def test_an_ending_never_joins_a_link_or_email(self):
        for text, expected in {
            "info@metrouni.edu.bdতে": "info@metrouni.edu.bd-zzz",
            "https://metrouni.edu.bdতে": "https://metrouni.edu.bd-zzz",
            "https://metrouni.edu.bd/a-এ": "https://metrouni.edu.bd/a-zzz",
            "www.metrouni.edu.bd-তে": "www.metrouni.edu.bd-zzz",
        }.items():
            self.assertEqual(to_banglish(text, hostile), expected)

    def test_a_bangla_path_is_part_of_the_link(self):
        for link in (
            "https://bn.wikipedia.org/wiki/বাংলাদেশ",
            "https://a.bd/নোটিশ/১২",
            "https://a.bd/নোটিশ-১২?id=৫",
        ):
            self.assertEqual(to_banglish(f"{link}। শেষ", hostile), f"{link}. zzz")

    def test_bangla_after_a_slash_stays_because_changing_a_link_is_worse(self):
        text = "http://metrouni.edu.bd/ই"
        self.assertEqual(to_banglish(text, hostile), text)

    def test_an_emoji_built_with_a_joiner_survives(self):
        family = "\U0001f468‍\U0001f469‍\U0001f467"
        self.assertEqual(to_banglish(family), family)

    def test_no_bangla_is_left_for_any_code_point(self):
        for code in range(0x0980, 0x0A00):
            text = f"ক {chr(code)} ক{chr(code)} {chr(code)}ক"
            with self.subTest(code=hex(code)):
                self.assertIsNone(BANGLA_SCRIPT.search(to_banglish(text)))

    def test_many_mixed_texts_keep_every_fact(self):
        chance = random.Random(13)
        for romanize in (rule_based, hostile):
            for _ in range(2000):
                text, facts = sentence(chance)
                assert_facts_survive(self, text, facts, to_banglish(text, romanize))


@unittest.skipUnless(HAS_MODEL, "needs the trained files: train_banglish.py --test")
class ShippedModelTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.model = Romanizer(SHIPPED)

    def test_many_mixed_texts_keep_every_fact(self):
        chance = random.Random(14)
        for _ in range(2000):
            text, facts = sentence(chance)
            assert_facts_survive(self, text, facts, to_banglish(text, self.model.word))

    def test_it_can_only_write_latin_letters(self):
        self.assertRegex(self.model.target, "^[a-z]+$")

    def test_every_word_comes_back_as_latin_letters(self):
        for word in WORDS + list(MONTHS):
            self.assertRegex(self.model.word(word), "^[a-z]+$")


class ContentTests(unittest.TestCase):
    """Real answers. The files come from the collectors, and may not exist yet."""

    def bodies(self):
        return [
            json.loads(line)["body_bn"]
            for path in sorted(CONTENT.glob("*.jsonl"))
            for line in path.read_text("utf-8").splitlines()
            if line.strip()
        ]

    def check(self, romanize):
        for body in self.bodies():
            links = re.findall(rf"{banglish.LINK}|{banglish.EMAIL}", body)
            assert_facts_survive(self, body, links, to_banglish(body, romanize))

    def test_every_answer_keeps_its_facts_under_the_rules(self):
        self.check(rule_based)

    def test_every_answer_keeps_its_facts_under_a_broken_model(self):
        self.check(hostile)

    @unittest.skipUnless(HAS_MODEL, "needs the trained files: train_banglish.py --test")
    def test_every_answer_keeps_its_facts_under_the_model(self):
        self.check(Romanizer(SHIPPED).word)


A, B = FIRST_LETTER, FIRST_LETTER + 1


def scripted(steps):
    """A fake decoder: {token: {next token: probability}}. The rest are all but impossible."""

    def run(_, inputs):
        logits = np.full((1, FIRST_LETTER + 2), -50.0, dtype=np.float32)
        for token, chance in steps.get(int(inputs["token"][0]), {}).items():
            logits[0, token] = np.log(chance)
        return [logits, inputs["state"]]

    return run


class RomanizerTests(unittest.TestCase):
    """The decoding loop, with a fake model that says which letter follows which."""

    def romanizer(self, steps):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        (Path(folder.name) / banglish.META).write_text(
            json.dumps({"source": "কম", "target": "ab"}), "utf-8"
        )
        encoder, decoder = mock.Mock(), mock.Mock()
        encoder.run.return_value = [np.zeros((1, 1, 2)), np.zeros((1, 1, 2))]
        decoder.run.side_effect = scripted(steps)
        with mock.patch("onnxruntime.InferenceSession", side_effect=[encoder, decoder]):
            return Romanizer(Path(folder.name)), encoder, decoder

    def test_it_stops_at_the_end_of_the_word(self):
        model, _, _ = self.romanizer({START: {A: 1}, A: {B: 1}, B: {END: 1}})
        self.assertEqual(model.word("কম"), "ab")

    def test_a_likelier_first_letter_can_still_lose(self):
        steps = {
            START: {A: 0.6, B: 0.4},
            A: {
                END: 0.1,
                A: 0.1,
            },  # a dead end, which the likeliest letter alone walks into
            B: {END: 0.9},
        }
        model, _, _ = self.romanizer(steps)
        self.assertEqual(model.word("ক"), "b")

    def test_it_never_writes_a_token_that_is_not_a_letter(self):
        model, _, _ = self.romanizer(
            {START: {PADDING: 0.5, START: 0.3, A: 0.2}, A: {END: 1}}
        )
        self.assertEqual(model.word("ক"), "a")

    def test_a_model_that_never_ends_stops_and_falls_back_to_the_rules(self):
        model, _, decoder = self.romanizer({START: {A: 1}, A: {A: 1}})
        self.assertEqual(model.word("কম"), rule_based("কম"))
        self.assertLessEqual(decoder.run.call_count, MAX_WORD * 2 * BEAM)

    def test_a_word_is_decoded_once(self):
        model, encoder, _ = self.romanizer({START: {A: 1}, A: {END: 1}})
        self.assertEqual(model.word("ক"), model.word("ক"))
        self.assertEqual(encoder.run.call_count, 1)

    def test_an_empty_answer_falls_back_to_the_rules(self):
        model, _, _ = self.romanizer({START: {END: 1}})
        self.assertEqual(model.word("কম"), rule_based("কম"))

    def test_a_letter_it_never_saw_goes_to_the_rules(self):
        model, encoder, _ = self.romanizer({})
        self.assertEqual(model.word("কল"), rule_based("কল"))
        encoder.run.assert_not_called()

    def test_a_word_longer_than_any_it_learned_goes_to_the_rules(self):
        model, encoder, _ = self.romanizer({})
        word = "ক" * (MAX_WORD + 1)
        self.assertEqual(model.word(word), rule_based(word))
        encoder.run.assert_not_called()


class ScoreTests(unittest.TestCase):
    def test_edit_distance(self):
        for first, second, expected in (
            ("", "", 0),
            ("", "abc", 3),
            ("abc", "abc", 0),
            ("kitten", "sitting", 3),
            ("tomar", "tumar", 1),
        ):
            self.assertEqual(edit_distance(first, second), expected)
            self.assertEqual(edit_distance(second, first), expected)

    def test_any_spelling_a_person_wrote_is_right(self):
        lexicon = {"ক": {"ko": 3, "ka": 1}, "খ": {"kho": 1}}
        result = score(lexicon, {"ক": "ka", "খ": "ko"}.get)
        self.assertEqual(result["word_accuracy"], 0.5)
        self.assertEqual(result["words"], 2)

    def test_errors_are_counted_against_the_closest_spelling(self):
        lexicon = {"ক": {"abcd": 1, "zzzzzzzz": 9}}
        self.assertEqual(score(lexicon, {"ক": "abcx"}.get)["cer"], 0.25)

    def test_a_lexicon_row_with_a_digit_is_left_out(self):
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / "lexicon.tsv"
            path.write_text("২জি\tduiji\t1\nকলম\tkolom\t2\nকলম\tkalam\t1\n", "utf-8")
            self.assertEqual(read_lexicon(path), {"কলম": {"kolom": 2, "kalam": 1}})


class FakeWords:
    word = staticmethod(lambda word: "x")


class ServiceTests(unittest.TestCase):
    def client(self, models):
        patch = mock.patch.object(serve, "load", return_value=models)
        patch.start()
        self.addCleanup(patch.stop)
        context = TestClient(serve.app)
        self.addCleanup(context.__exit__, None, None, None)
        return context.__enter__()

    def with_model(self):
        return self.client(dataclasses.replace(tiny_models(), banglish=FakeWords()))

    def test_a_text_comes_back_converted(self):
        response = self.with_model().post(
            "/banglish", json={"text": "ফি ৫,০০০ টাকা।\n• info@metrouni.edu.bd"}
        )
        self.assertEqual(response.status_code, 200)
        self.assertEqual(
            response.json(), {"text": "x 5,000 x.\n• info@metrouni.edu.bd"}
        )

    def test_health_says_it_is_there(self):
        self.assertIs(self.with_model().get("/health").json()["banglish"], True)

    def test_the_outer_line_breaks_stay(self):
        response = self.with_model().post("/banglish", json={"text": "\nফি\n"})
        self.assertEqual(response.json(), {"text": "\nx\n"})

    def test_the_longest_allowed_text_passes(self):
        response = self.with_model().post(
            "/banglish", json={"text": "ক" * MAX_BANGLISH}
        )
        self.assertEqual(response.status_code, 200)

    def test_a_longer_text_is_refused(self):
        response = self.with_model().post(
            "/banglish", json={"text": "ক" * (MAX_BANGLISH + 1)}
        )
        self.assertEqual(response.status_code, 422)

    def test_bad_input_is_refused_without_repeating_it(self):
        client = self.with_model()
        secret = "গোপন-বার্তা"
        for body in (
            {"text": ""},
            {"text": 5},
            {"message": secret},
            {"text": [secret]},
            {"text": secret * 1000},
            {},
        ):
            with self.subTest(body=str(body)[:40]):
                response = client.post("/banglish", json=body)
                self.assertEqual(response.status_code, 422)
                self.assertEqual(response.json(), {"detail": "invalid request"})

    def test_a_broken_character_is_refused(self):
        response = self.with_model().post(
            "/banglish",
            content=b'{"text": "\\ud800"}',
            headers={"content-type": "application/json"},
        )
        self.assertEqual(response.status_code, 422)

    def test_without_the_model_it_says_503(self):
        client = self.client(tiny_models())
        response = client.post("/banglish", json={"text": "ফি"})
        self.assertEqual(response.status_code, 503)
        self.assertNotIn("ফি", response.text)

    def test_without_the_model_health_says_false_and_the_rest_runs(self):
        client = self.client(tiny_models())
        self.assertIs(client.get("/health").json()["banglish"], False)
        response = client.post("/understand", json={"text": "library kothay"})
        self.assertEqual(response.status_code, 200)

    def test_the_first_user_does_not_pay_for_the_warm_up(self):
        calls = []
        words = FakeWords()
        words.word = lambda word: calls.append(word) or "x"
        self.client(dataclasses.replace(tiny_models(), banglish=words))
        self.assertTrue(calls)


class LoadTests(unittest.TestCase):
    """load() with the other models stubbed, and the optional one switched around."""

    def load(self, folder):
        (Path(folder) / "run.json").write_text(
            json.dumps({"sklearn": sklearn.__version__, "dataset_sha256": "abc"}),
            "utf-8",
        )
        saved = {"sklearn": sklearn.__version__, "embedder_sha256": None}
        with (
            mock.patch.object(predict.joblib, "load", return_value=saved),
            mock.patch.object(predict, "Network"),
            mock.patch.object(
                predict, "Romanizer", return_value="the model"
            ) as romanizer,
        ):
            return predict.load(Path(folder)), romanizer

    def write(self, folder, names):
        words = Path(folder) / "banglish"
        words.mkdir()
        for name in names:
            (words / name).write_text("x", "utf-8")

    def test_a_missing_folder_is_no_failure(self):
        with tempfile.TemporaryDirectory() as folder:
            models, romanizer = self.load(folder)
        self.assertIsNone(models.banglish)
        romanizer.assert_not_called()

    def test_a_missing_file_is_no_failure(self):
        for missing in banglish.FILES:
            with self.subTest(missing=missing), tempfile.TemporaryDirectory() as folder:
                self.write(folder, set(banglish.FILES) - {missing})
                models, romanizer = self.load(folder)
                self.assertIsNone(models.banglish)
                romanizer.assert_not_called()

    def test_all_the_files_load_it(self):
        with tempfile.TemporaryDirectory() as folder:
            self.write(folder, banglish.FILES)
            models, _ = self.load(folder)
        self.assertEqual(models.banglish, "the model")


@unittest.skipUnless(HAS_TORCH, "needs: uv run --group train")
class TrainingTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        import train_banglish

        cls.train = train_banglish

    def test_a_batch_holds_words_of_one_length(self):
        rows = [("ক" * (i % 5 + 1), "a") for i in range(50)]
        chunks = self.train.length_batches(rows, 4, random.Random(1))
        self.assertTrue(
            all(len({len(word) for word, _ in chunk}) == 1 for chunk in chunks)
        )
        self.assertEqual(sum(map(len, chunks)), 50)
        self.assertLessEqual(max(map(len, chunks)), 4)

    def test_the_three_ways_to_pick_training_pairs(self):
        lexicon = {"ক": {"ko": 3, "ka": 1}}
        pick = self.train.training_pairs
        self.assertEqual(pick(lexicon, "best"), [("ক", "ko")])
        self.assertEqual(len(pick(lexicon, "all")), 2)
        self.assertEqual(len(pick(lexicon, "counted")), 4)
        self.assertEqual(len(pick(lexicon, "squared")), 10)

    def test_plenty_of_memory_means_no_wait(self):
        sleep = mock.Mock()
        self.train.wait_for_memory(lambda: 50, sleep)
        sleep.assert_not_called()

    def test_it_pauses_at_25_percent_and_carries_on_when_memory_returns(self):
        sleep = mock.Mock()
        with contextlib.redirect_stdout(io.StringIO()):
            self.train.wait_for_memory(mock.Mock(side_effect=[24, 22, 30]), sleep)
        self.assertEqual(sleep.call_count, 2)

    def test_it_stops_below_20_percent(self):
        for levels in ([19], [24, 19]):
            with (
                self.assertRaises(SystemExit),
                contextlib.redirect_stdout(io.StringIO()),
            ):
                self.train.wait_for_memory(mock.Mock(side_effect=levels), mock.Mock())

    def folders(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        root = Path(folder.name)
        lexicon = root / "lexicon.tsv"
        lexicon.write_text("কলম\tkolom\t2\n", "utf-8")
        candidate = root / "candidate"
        candidate.mkdir()
        for name in banglish.FILES:
            (candidate / name).write_text("x", "utf-8")
        for target, value in (
            ("REPORT", root / "report.json"),
            ("CANDIDATE", candidate),
            ("FOLDER", root / "banglish"),
            ("lexicon_file", lambda split: lexicon),
            ("code_version", lambda: "test"),
        ):
            patch = mock.patch.object(self.train, target, value)
            patch.start()
            self.addCleanup(patch.stop)
        return root, candidate

    def look(self, guess):
        measured = score({"কলম": {"kolom": 1}}, {"কলম": guess}.get)
        result = {**measured, "ms_per_word": 1, "bytes": {}}
        with (
            mock.patch.object(self.train, "measure", return_value=result),
            contextlib.redirect_stdout(io.StringIO()),
        ):
            self.train.test()

    def test_a_winning_model_moves_in_to_serve(self):
        root, candidate = self.folders()
        with mock.patch.object(self.train, "rule_based", return_value="wrong"):
            self.look("kolom")
        for name in banglish.FILES:
            self.assertTrue((root / "banglish" / name).exists())
            self.assertFalse((candidate / name).exists())
        report = json.loads((root / "report.json").read_text("utf-8"))
        self.assertTrue(report["model_beats_rules"])

    def test_a_model_that_loses_does_not_serve(self):
        root, candidate = self.folders()
        with self.assertRaises(SystemExit):
            self.look("wrong")
        self.assertFalse((root / "banglish").exists())
        self.assertTrue((candidate / banglish.ENCODER).exists())

    def test_a_tie_does_not_serve(self):
        root, _ = self.folders()
        with self.assertRaises(SystemExit):
            self.look(rule_based("কলম"))
        self.assertFalse((root / "banglish").exists())

    def test_the_test_split_gets_one_look(self):
        root, _ = self.folders()
        (root / "report.json").write_text("{}", "utf-8")
        with mock.patch.object(self.train, "measure") as measure:
            with self.assertRaises(SystemExit):
                self.train.test()
        measure.assert_not_called()

    def test_the_exported_file_decodes_like_the_training_model(self):
        rows = [("কম", "kom"), ("মক", "mok"), ("কক", "kok"), ("মম", "mom")]
        alphabets = self.train.Alphabets.of(rows)
        settings = {
            "seed": 1,
            "embedding": 8,
            "hidden": 16,
            "dropout": 0.0,
            "lr": 0.02,
            "weight_decay": 0.0,
            "batch": 4,
            "epochs": 30,
            "smoothing": 0.0,
        }
        model = self.train.fit(rows, settings, alphabets, log=lambda line: None)
        words = [word for word, _ in rows]
        expected = self.train.greedy(model, alphabets, words)
        with tempfile.TemporaryDirectory() as folder:
            self.train.export(model, alphabets, Path(folder), {})
            served = Romanizer(Path(folder))
            self.assertEqual({word: served.decode(word) for word in words}, expected)


if __name__ == "__main__":
    unittest.main()
