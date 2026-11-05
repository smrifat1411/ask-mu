"""Train the duplicate model: are these two notices the same notice?

The website holds only 6 real repost pairs, and no Telegram post has been collected yet.
Real pairs are used, and the rest of the positives are simulated reposts of real
notices, so a score here says the method works, not that AI-NTC-03 is met. The negatives
are all real: pairs such as "CSE Mid Term Routine" and "BBA Mid Term Routine".

Wrongly merging two notices is the worse error, so the rule against different audiences
runs first, and the threshold is chosen for precision on scores from models that never
saw the pair. The object saved is the object measured.
Usage: uv run train_duplicates.py
"""

import csv
import json
import random
import re
from datetime import date

import joblib
import numpy as np
import sklearn
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.linear_model import LogisticRegression
from sklearn.model_selection import StratifiedKFold, cross_val_predict

from duplicates import clean, different_audience, features
from predict import GENERATED
from text import NOTICE_TEXT_LIMIT, notice_text
from train_notices import HERE, LABELS, TEST_FROM, TEXT

PAIRS = HERE / "notice_duplicates.csv"
MODEL = GENERATED / "duplicates.joblib"

SEED = 13
WINDOW_DAYS = 3  # the collector compares notices this close in time
MIN_SIMILAR = 0.3  # below this, two notices are too different to be a hard example
TARGET_PRECISION = 0.95  # AI-NTC-03
MIN_TITLE = 20  # the same limit as the collector: a short title identifies nothing

OPENERS = ("", "Notice: ", "NOTICE\n", "📢 ", "Dear students,\n", "জরুরি বিজ্ঞপ্তি\n")
CLOSERS = ("", "\nRegistrar Office", "\nThank you", " #notice", "\nধন্যবাদ")


def repost(title, body, rng):
    """How a channel admin might post a notice that is already on the website."""
    first_sentence = re.split(r"(?<=[.।])\s", body or "")[0]
    text = rng.choice(
        [
            f"{title}\n{body}",
            body or title,
            f"{title}\n{first_sentence}",
            first_sentence or title,
        ]
    )
    return rng.choice(OPENERS) + " ".join(text.split(" ")) + rng.choice(CLOSERS)


def load():
    with TEXT.open(encoding="utf-8", newline="") as sheet:
        text = {row["content_hash"]: row for row in csv.DictReader(sheet)}
    with LABELS.open(encoding="utf-8", newline="") as sheet:
        rows = [
            {**row, "body": text[row["content_hash"]]["body"] or ""}
            for row in csv.DictReader(sheet)
        ]
    for row in rows:
        # What the service compares, or the features here would not be the ones it sees
        row["full"] = notice_text(row["title"], row["body"])
    with PAIRS.open(encoding="utf-8", newline="") as sheet:
        same = {
            frozenset((row["first_hash"], row["second_hash"]))
            for row in csv.DictReader(sheet)
        }
    return rows, same


def days_apart(first, second):
    return abs((date.fromisoformat(first) - date.fromisoformat(second)).days)


def build_pairs(rows, same, vectorizer):
    """Every hard real negative, the real positives, and one simulated repost per notice."""
    cleaned = [clean(row["full"]) for row in rows]
    vectors = vectorizer.transform(cleaned)
    similar = (vectors @ vectors.T).toarray()
    rng = random.Random(SEED)
    pairs = []
    for i, first in enumerate(rows):
        for j in range(i + 1, len(rows)):
            second = rows[j]
            key = frozenset((first["content_hash"], second["content_hash"]))
            if key in same or similar[i, j] >= MIN_SIMILAR:
                pairs.append(
                    {
                        "a": first["full"],
                        "b": second["full"],
                        "label": int(key in same),
                        "kind": "real",
                        "days": days_apart(first["published"], second["published"]),
                        "older_side": max(first["published"], second["published"])
                        < TEST_FROM,
                        "mixed": (first["published"] < TEST_FROM)
                        != (second["published"] < TEST_FROM),
                    }
                )
        if len(first["title"]) >= MIN_TITLE:
            pairs.append(
                {
                    "a": first["full"],
                    "b": repost(first["title"], first["body"], rng)[:NOTICE_TEXT_LIMIT],
                    "label": 1,
                    "kind": "simulated",
                    "days": 0,
                    "older_side": first["published"] < TEST_FROM,
                    "mixed": False,
                }
            )
    return [pair for pair in pairs if not pair["mixed"]]


def measure(truth, predicted):
    truth, predicted = np.array(truth), np.array(predicted)
    hits = int((truth & predicted).sum())
    return {
        "precision": hits / predicted.sum() if predicted.sum() else 0.0,
        "recall": hits / truth.sum() if truth.sum() else 0.0,
        "positives": int(truth.sum()),
        "negatives": int((1 - truth).sum()),
        "wrong_merges": int(((1 - truth) & predicted).sum()),
    }


def pick_threshold(truth, scores):
    """The lowest threshold with no wrong merge at the target, so the most are caught."""
    truth = np.array(truth)
    for threshold in sorted(set(np.round(scores, 3))):
        chosen = scores >= threshold
        if chosen.any() and truth[chosen].mean() >= TARGET_PRECISION:
            return float(threshold)
    return 1.0


def new_model():
    return LogisticRegression(class_weight="balanced", max_iter=1000)


def window_report(pairs, merged):
    """The pairs the collector really sends: real notices close in time.

    Positives here are the few real reposts, so this is the score that says most.
    """
    chosen = [
        (pair["label"], bool(hit))
        for pair, hit in zip(pairs, merged)
        if pair["kind"] == "real" and pair["days"] <= WINDOW_DAYS
    ]
    return {
        "pairs": len(chosen),
        "merges": sum(hit for _, hit in chosen),
        "wrong_merges": sum(hit and not label for label, hit in chosen),
        "real_reposts": sum(label for label, _ in chosen),
        "real_reposts_found": sum(hit and label for label, hit in chosen),
    }


def main():
    rows, same = load()
    vectorizer = TfidfVectorizer(
        analyzer="char_wb", ngram_range=(2, 5), sublinear_tf=True, min_df=2
    ).fit(clean(row["full"]) for row in rows if row["published"] < TEST_FROM)
    pairs = build_pairs(rows, same, vectorizer)
    older = [pair for pair in pairs if pair["older_side"]]
    newest = [pair for pair in pairs if not pair["older_side"]]

    def table(chosen):
        return np.array([features(vectorizer, p["a"], p["b"]) for p in chosen])

    def allowed(chosen):
        return np.array([not different_audience(p["a"], p["b"]) for p in chosen])

    older_x, newest_x = table(older), table(newest)
    older_y = np.array([pair["label"] for pair in older])
    newest_y = [pair["label"] for pair in newest]
    older_allowed, newest_allowed = allowed(older), allowed(newest)

    # Each older pair is scored by a model that never saw it, so the threshold is fair
    unseen = cross_val_predict(
        new_model(),
        older_x,
        older_y,
        cv=StratifiedKFold(5, shuffle=True, random_state=SEED),
        method="predict_proba",
    )[:, 1]
    threshold = pick_threshold(older_y[older_allowed], unseen[older_allowed])
    older_merged = older_allowed & (unseen >= threshold)

    model = new_model().fit(older_x, older_y)
    newest_merged = newest_allowed & (model.predict_proba(newest_x)[:, 1] >= threshold)

    text_threshold = pick_threshold(older_y, older_x[:, 0])
    report = {
        "note": "Most positives are simulated, so this counts toward no target.",
        "pairs": {"older": len(older), "newest": len(newest)},
        "real_positives": sum(p["label"] and p["kind"] == "real" for p in pairs),
        "threshold": threshold,
        "weights": dict(
            zip(("similarity", "containment", "numbers"), model.coef_[0].round(2).tolist())
        ),
        "kept_apart_by_audience": int((~older_allowed).sum() + (~newest_allowed).sum()),
        "window_real_pairs": window_report(
            older + newest, older_merged.tolist() + newest_merged.tolist()
        ),
        "older_unseen": measure(older_y.tolist(), older_merged.tolist()),
        "newest": measure(newest_y, newest_merged.tolist()),
        "newest_text_similarity_only": {
            "threshold": text_threshold,
            **measure(newest_y, (newest_x[:, 0] >= text_threshold).tolist()),
        },
    }
    print(json.dumps(report, indent=2, ensure_ascii=False))

    joblib.dump(
        {
            "vectorizer": vectorizer,
            "model": model,
            "threshold": threshold,
            "sklearn": sklearn.__version__,
        },
        MODEL,
    )
    (GENERATED / "duplicates-report.json").write_text(
        json.dumps(report, indent=2) + "\n", "utf-8"
    )


if __name__ == "__main__":
    main()
