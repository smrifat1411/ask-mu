"""Train the question and language models, and the baselines they must beat.

Validation here is synthetic, so it is only for choosing settings and comparing runs.
Targets are judged by evaluate.py on the real test set (AI spec, section 9).
Usage: uv run train.py
"""

import csv
import json
import platform
import subprocess
import time
from collections import Counter
from datetime import datetime, timezone
from pathlib import Path

import joblib
import numpy as np
import sklearn
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.linear_model import LogisticRegression
from sklearn.pipeline import make_pipeline

from generate import DATASET, SEED
from predict import GENERATED, VOCABULARY, sha256
from spelling import Speller
from text import OUT_OF_SCOPE, STYLES, normalize

HERE = Path(__file__).parent
TEST_SET = HERE / "test_questions.csv"
CONTENT = HERE.parent / "collectors" / "content"
LEXICON = GENERATED / "dakshina"  # train_banglish.py --download fetches it

INTENT_NGRAMS = (2, 5)
LANGUAGE_NGRAMS = (1, 4)
C_VALUES = (1, 10, 100)
LANGUAGE_C = 10
ANSWER_PRECISION = 0.95  # AI-QST-02
MAX_STYLE_LOSS = 0.02  # how much rounding to int8 may cost one language style

# Baseline: the first topic with a matching word wins, and each keyword matches the
# start of a word, so a Bangla ending such as the one in "রুমে" still counts.
# Specific topics come first, because "bus" alone says less than "bus route".
KEYWORDS = [
    ("thanks", "thank thx tnx dhonnobad donnobad ধন্যবাদ থ্যাংক jazak"),
    (
        "bot_identity",
        "tumi_ke তুমি_কে who_are_you your_name tomar_nam তোমার_নাম what_can_you",
    ),
    ("exam_seat", "seat sit_plan সিট exam_hall exam_room পরীক্ষার_হল পরীক্ষার_রুম"),
    ("scholarship", "scholarship waiver waver britti স্কলারশিপ ওয়েভার বৃত্তি"),
    ("admission_deadline", "deadline last_date shesh_tarikh শেষ_তারিখ"),
    (
        "transcript",
        "transcript mark_sheet marksheet grade_sheet ট্রান্সক্রিপ্ট মার্কশিট",
    ),
    ("certificate", "certificate sonod testimonial সার্টিফিকেট সনদ"),
    ("one_stop", "one_stop onestop id_card ওয়ান_স্টপ আইডি_কার্ড"),
    ("library", "library লাইব্রেরি"),
    ("clubs", "club ক্লাব bncc rover"),
    (
        "about_university",
        "history itihash ইতিহাস convocation সমাবর্তন vision mission ভিশন মিশন ragging iqac",
    ),
    ("career", "career internship job chakri cv resume ক্যারিয়ার ইন্টার্নশিপ চাকরি"),
    ("latest_notice", "latest_notice new_notice notun_notice নতুন_নোটিশ সর্বশেষ"),
    ("notice_search", "notice ghoshona নোটিশ নোটিস ঘোষণা"),
    (
        "live_bus",
        "bus_ekhon bus_koi bus_kothay বাস_কোথায় where_is_the_bus live_location track",
    ),
    ("bus_route", "route rasta stop রুট স্টপ"),
    ("next_bus", "bus gari বাস"),
    ("free_room", "khali faka free_room empty_room খালি ফাঁকা"),
    ("next_class", "next_class porer_class পরের_ক্লাস"),
    ("class_room", "kon_room which_room room_number রুম"),
    ("teacher_schedule", "counseling কাউন্সেলিং"),
    ("routine_today", "routine রুটিন schedule"),
    ("exam_date", "exam porikkha পরীক্ষা final mid quiz ফাইনাল"),
    ("academic_calendar", "calendar ক্যালেন্ডার chuti ছুটি holiday semester সেমিস্টার"),
    ("fees", "fee ফি tuition টিউশন khoroch খরচ cost taka টাকা"),
    ("eligibility", "gpa জিপিএ eligible joggota যোগ্যতা requirement"),
    ("admission_steps", "admission vorti ভর্তি apply আবেদন"),
    ("programmes", "program department subject সাবজেক্ট বিভাগ"),
    ("find_office", "office অফিস address ঠিকানা"),
    ("find_teacher", "sir mam madam স্যার ম্যাম teacher শিক্ষক"),
    ("greeting", "hi hello hey salam assalam সালাম হাই হ্যালো"),
]
KEYWORDS = [
    (topic, [normalize(word.replace("_", " ")) for word in words.split()])
    for topic, words in KEYWORDS
]


def keyword_topic(text):
    padded = " " + normalize(text)
    for topic, words in KEYWORDS:
        if any(f" {word}" in padded for word in words):
            return topic
    return OUT_OF_SCOPE


def text_model(ngrams, c):
    """Character n-grams, because Banglish has no fixed spelling to learn whole words from.

    The cleaning lives inside the pipeline, so the saved model carries it to serving.
    """
    return make_pipeline(
        TfidfVectorizer(
            analyzer="char_wb",
            ngram_range=ngrams,
            preprocessor=normalize,
            sublinear_tf=True,
            min_df=2,
        ),
        LogisticRegression(C=c, class_weight="balanced", max_iter=2000),
    )


def accuracy(truth, predicted):
    return float(np.mean(np.array(truth) == np.array(predicted)))


def by_style(rows, predicted):
    """Overall and per language style, since a good average can hide a weak style."""
    scores = {"overall": accuracy([r["topic"] for r in rows], predicted)}
    for style in STYLES:
        pairs = [
            (r["topic"], p) for r, p in zip(rows, predicted) if r["style"] == style
        ]
        if pairs:
            scores[style] = accuracy(*zip(*pairs))
    return scores


def answered_precision(truth, predicted, confidence, threshold):
    """AI-QST-02: of the messages the system chooses to answer, the share it got right."""
    answered = (confidence >= threshold) & (predicted != OUT_OF_SCOPE)
    if not answered.any():
        return 0.0, 0.0
    return float(np.mean(truth[answered] == predicted[answered])), float(
        answered.mean()
    )


def pick_threshold(truth, predicted, confidence):
    """The lowest confidence that still meets AI-QST-02, so the most questions get answered."""
    for threshold in sorted(set(confidence.round(3))):
        if (
            answered_precision(truth, predicted, confidence, threshold)[0]
            >= ANSWER_PRECISION
        ):
            return float(threshold)
    return 1.0


def report(rows, scores, labels):
    """The same measures train.py records, so the two models can be compared."""
    truth = np.array([row["topic"] for row in rows])
    predicted = np.array(labels)[scores.argmax(axis=1)]
    confidence = scores.max(axis=1)
    threshold = pick_threshold(truth, predicted, confidence)
    precision, coverage = answered_precision(truth, predicted, confidence, threshold)
    out_of_scope = truth == OUT_OF_SCOPE
    declined = (predicted == OUT_OF_SCOPE) | (confidence < threshold)
    return {
        "validation": by_style(rows, predicted),
        "threshold": threshold,
        "validation_answered_precision": precision,
        "validation_coverage": coverage,
        "validation_out_of_scope_declined": float(declined[out_of_scope].mean()),
    }


def check_small_file(full, small):
    """Rounding costs a little. A style losing much more means the file is broken."""
    lost = {style: full[style] - small[style] for style in STYLES}
    worst = max(lost, key=lost.get)
    if lost[worst] > MAX_STYLE_LOSS:
        raise SystemExit(f"The small file lost {lost[worst]:.1%} on {worst}. Not shipping.")


def latency_ms(model, texts):
    """One message at a time, because that is how chat calls it."""
    times = []
    for text in texts:
        started = time.perf_counter()
        model.predict_proba([text])
        times.append((time.perf_counter() - started) * 1000)
    return float(np.percentile(times, 95))


def test_questions():
    """Normalized real test questions, or none yet."""
    if not TEST_SET.exists():
        return set()
    with TEST_SET.open(encoding="utf-8-sig", newline="") as sheet:
        return {normalize(row["question"]) for row in csv.DictReader(sheet)}


def without_test_questions(rows):
    """The test set cannot change, so an accidental match leaves the training data."""
    locked = test_questions()
    return [row for row in rows if normalize(row["text"]) not in locked]


def vocabulary_texts(rows, content):
    """What the speller may correct towards: the questions training may use, and the rows."""
    return [row["text"] for row in rows] + [
        row[field] for row in content for field in ("title_en", "title_bn", "body_en", "body_bn")
    ]


def lexicon_words(folder=LEXICON):
    """Every Bangla word of the Dakshina lexicon and every Latin spelling people gave it."""
    files = sorted(folder.glob("bn.translit.sampled.*.tsv"))
    if not files:
        raise SystemExit("No Dakshina lexicon. Run train_banglish.py --download first.")
    return {
        normalize(word)
        for path in files
        for line in path.read_text("utf-8").splitlines()
        for word in line.split("\t")[:2]
    }


def content_rows(folder=CONTENT):
    return [
        json.loads(line)
        for path in sorted(folder.glob("*.jsonl"))
        for line in path.read_text("utf-8").splitlines()
    ]


def dataset_rows():
    """Every dataset row, and the rows training may use."""
    with DATASET.open(encoding="utf-8") as dataset:
        rows = [json.loads(line) for line in dataset]
    return rows, without_test_questions(rows)


def code_version():
    def git(*args):
        return subprocess.run(
            ["git", *args], cwd=HERE, capture_output=True, text=True, check=True
        ).stdout.strip()

    return git("rev-parse", "--short", "HEAD") + (
        "-dirty" if git("status", "--porcelain", ".") else ""
    )


def main():
    rows, kept = dataset_rows()
    print(f"Removed {len(rows) - len(kept)} rows that match a test question")

    train = [row for row in kept if row["split"] == "train"]
    validation = [row for row in kept if row["split"] == "validation"]
    train_text = [row["text"] for row in train]
    train_topic = [row["topic"] for row in train]
    val_text = [row["text"] for row in validation]
    val_topic = np.array([row["topic"] for row in validation])

    majority = Counter(train_topic).most_common(1)[0][0]
    baselines = {
        "majority": by_style(validation, [majority] * len(validation)),
        "keywords": by_style(validation, [keyword_topic(text) for text in val_text]),
    }

    fitted = {}
    for c in C_VALUES:
        fitted[c] = text_model(INTENT_NGRAMS, c).fit(train_text, train_topic)
        score = accuracy(val_topic, fitted[c].predict(val_text))
        print(f"C={c}: validation {score:.4f}")
    best_c = max(C_VALUES, key=lambda c: accuracy(val_topic, fitted[c].predict(val_text)))

    scores = fitted[best_c].predict_proba(val_text)
    predicted = fitted[best_c].classes_[scores.argmax(axis=1)]
    confidence = scores.max(axis=1)
    threshold = pick_threshold(val_topic, predicted, confidence)
    precision, coverage = answered_precision(val_topic, predicted, confidence, threshold)
    out_of_scope = val_topic == OUT_OF_SCOPE
    declined = (predicted == OUT_OF_SCOPE) | (confidence < threshold)

    latin_train = [row for row in train if row["style"] != "bangla"]
    latin_val = [row for row in validation if row["style"] != "bangla"]
    language_score = accuracy(
        [row["style"] for row in latin_val],
        text_model(LANGUAGE_NGRAMS, LANGUAGE_C)
        .fit([row["text"] for row in latin_train], [row["style"] for row in latin_train])
        .predict([row["text"] for row in latin_val]),
    )

    # Holding templates out was how we measured. Now the settings are chosen, so the
    # shipped model learns from every template: a held-out template is a way of asking
    # that it would otherwise never see. The threshold stays from the held-out run,
    # because confidence on sentences a model trained on proves nothing.
    intent = text_model(INTENT_NGRAMS, best_c).fit(
        [row["text"] for row in kept], [row["topic"] for row in kept]
    )
    latin = [row for row in kept if row["style"] != "bangla"]
    language = text_model(LANGUAGE_NGRAMS, LANGUAGE_C).fit(
        [row["text"] for row in latin], [row["style"] for row in latin]
    )

    run = {
        "note": (
            "Validation is synthetic and counts toward no target. Its scores come from "
            "the model fitted on the train split, before the final fit on all rows."
        ),
        "created": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "code_version": code_version(),
        "dataset_sha256": sha256(DATASET),
        "test_set_sha256": sha256(TEST_SET),
        "rows_removed_for_test_set": len(rows) - len(kept),
        "seed": SEED,
        "python": platform.python_version(),
        "sklearn": sklearn.__version__,
        "train_rows": len(train),
        "validation_rows": len(validation),
        "final_rows": len(kept),
        "baselines": baselines,
        "majority_topic": majority,
        "intent": {
            "model": "TF-IDF character n-grams with Logistic Regression",
            "ngrams": INTENT_NGRAMS,
            "C": best_c,
            "threshold": threshold,
            "validation": by_style(validation, predicted),
            "validation_answered_precision": precision,
            "validation_coverage": coverage,
            "validation_out_of_scope_declined": float(declined[out_of_scope].mean()),
            "p95_ms": latency_ms(intent, val_text[:500]),
        },
        "language": {
            "model": "TF-IDF character n-grams with Logistic Regression, Latin text only",
            "ngrams": LANGUAGE_NGRAMS,
            "C": LANGUAGE_C,
            "validation_latin_accuracy": language_score,
            "p95_ms": latency_ms(language, val_text[:500]),
        },
    }
    GENERATED.mkdir(exist_ok=True)
    joblib.dump(intent, GENERATED / "intent.joblib")
    joblib.dump(language, GENERATED / "language.joblib")
    Speller.from_texts(vocabulary_texts(kept, content_rows()), lexicon_words()).save(
        GENERATED / VOCABULARY
    )
    (GENERATED / "run.json").write_text(json.dumps(run, indent=2) + "\n", "utf-8")
    print(
        json.dumps(
            {key: run[key] for key in ("baselines", "intent", "language")}, indent=2
        )
    )


if __name__ == "__main__":
    main()
