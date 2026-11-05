"""Train the notice category model on real notices, and judge it on the newest ones.

The model is Logistic Regression over the same embeddings knowledge search uses. They
carry meaning across languages, so a Bangla notice lands near its English cousins, and
the service needs no second network. Run train_knowledge.py first: a new embedder means
this model must be fitted again.

Notices arrive over time, so the test set is the newest notices and the model only
ever learns from older ones. Settings are chosen by cross-validation on the older
notices. Look at the test score once, for the finished model.

Export the notice text first (labels live in notice_labels.csv):
  docker exec supabase_db_ask-mu psql -U postgres -c "copy (select content_hash, title,
  body, original_url from notices) to stdout with csv header" > generated/notices.csv

Usage:
  uv run train_notices.py --compare     cross-validation on the older notices only
  uv run train_notices.py --test        the one look at the newest notices
  uv run train_notices.py --test --again   a recorded second look, after a label change
  uv run train_notices.py --ship        fit the shipped model on every notice
  uv run --group train train_notices.py --base <model>    the same, for a transformer
  uv run train_notices.py --kappa       agreement with the second labeller
"""

import argparse
import csv
import json
from collections import Counter
from pathlib import Path

import joblib
import numpy as np
import sklearn
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import cohen_kappa_score, f1_score
from sklearn.model_selection import StratifiedKFold
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler

from evaluate import wilson
from predict import GENERATED, NETWORK_FILE, Network, sha256
from text import is_bangla, normalize, notice_text, passage_text

HERE = Path(__file__).parent
LABELS = HERE / "notice_labels.csv"
TEMPLATES = HERE / "notice_templates.txt"
SECOND_LABELS = HERE / "notice_second_labels.csv"
BANGLA_CHECK = HERE / "notice_bangla_check.csv"
TEXT = GENERATED / "notices.csv"
EMBEDDER = GENERATED / "embedder"
REPORT = GENERATED / "notice-report.json"

CATEGORIES = (
    "class_change",
    "exam",
    "result",
    "holiday",
    "admission",
    "payment",
    "event",
    "general",
)
FALLBACK = "general"
COPY_WORDS = 8  # this many words in a row, shared with a test notice, is a copy
TEST_FROM = "2024-06-01"
THRESHOLDS = (0.0, 0.3, 0.4, 0.5, 0.6)
VECTOR_C = 1.0
# Low confidence becomes general, so a rare notice can vanish there. The TF-IDF model lost
# exam change recall from 100% to 25% at 0.4. Check that recall before raising this.
THRESHOLD = 0.3
FOLDS = 5
CV_SEEDS = (13, 14, 15)


def load():
    """Labelled real notices, with exact reposts removed so one cannot sit on both sides."""
    with TEXT.open(encoding="utf-8", newline="") as sheet:
        text = {row["content_hash"]: row for row in csv.DictReader(sheet)}
    with LABELS.open(encoding="utf-8", newline="") as sheet:
        labels = list(csv.DictReader(sheet))

    rows, seen = [], {}
    for label in labels:
        notice = text[label["content_hash"]]
        row = {
            **label,
            "text": notice_text(notice["title"], notice["body"]),
            "original_url": notice["original_url"] or "",
        }
        key = normalize(row["text"])
        if key in seen:
            if seen[key]["category"] != row["category"]:
                raise SystemExit(f"Same text, two labels: {row['title']}")
            continue
        seen[key] = row
        rows.append(row)
    return rows


def synthetic():
    """Training-only rows for categories the website barely has."""
    lines = TEMPLATES.read_text("utf-8").splitlines()
    pairs = [
        line.split(" | ", 1) for line in lines if line and not line.startswith("#")
    ]
    return [{"text": text, "category": category} for category, text in pairs]


def split(rows):
    older = [row for row in rows if row["published"] < TEST_FROM]
    newest = [row for row in rows if row["published"] >= TEST_FROM]
    return older, newest


def tfidf_model(c=10):
    return make_pipeline(
        TfidfVectorizer(
            analyzer="char_wb",
            ngram_range=(2, 5),
            preprocessor=normalize,
            sublinear_tf=True,
            min_df=2,
        ),
        LogisticRegression(C=c, class_weight="balanced", max_iter=2000),
    )


def columns_of(model):
    return [list(model.classes_).index(category) for category in CATEGORIES]


def fit_tfidf(train_text, train_category):
    """Returns a function giving one row of scores per text, in CATEGORIES order."""
    model = tfidf_model().fit(train_text, train_category)
    columns = columns_of(model)
    return lambda texts: model.predict_proba(texts)[:, columns]


def vector_model():
    return make_pipeline(
        StandardScaler(),
        LogisticRegression(C=VECTOR_C, class_weight="balanced", max_iter=3000),
    )


def embedder(network):
    """Texts to vectors, remembered, because cross-validation asks for each one many times."""
    seen = {}

    def embed(texts):
        for text in texts:
            if text not in seen:
                seen[text] = network(passage_text(text))
        return np.array([seen[text] for text in texts])

    return embed


def fit_vectors(embed):
    def train(train_text, train_category):
        model = vector_model().fit(embed(train_text), train_category)
        columns = columns_of(model)
        return lambda texts: model.predict_proba(embed(texts))[:, columns]

    return train


def fit_transformer(base, epochs, lr, batch, seed):
    from finetune import fit, probabilities

    def train(train_text, train_category):
        model, tokenizer = fit(
            base,
            train_text,
            train_category,
            list(CATEGORIES),
            epochs,
            lr,
            batch,
            seed,
            lambda _: None,
        )
        return lambda texts: probabilities(model, tokenizer, texts)

    return train


def decide(probabilities, threshold=0.0):
    """Low confidence becomes general, and the original notice always stays visible."""
    best = probabilities.argmax(axis=1)
    return [
        CATEGORIES[i] if row[i] >= threshold else FALLBACK
        for i, row in zip(best, probabilities)
    ]


def scores(rows, predicted):
    """Macro F1 counts only categories present here: one with no rows says nothing."""
    truth = [row["category"] for row in rows]
    present = sorted(set(truth))
    per_class = f1_score(
        truth, predicted, labels=present, average=None, zero_division=0
    )
    report = {
        "n": len(rows),
        "accuracy": float(np.mean(np.array(truth) == np.array(predicted))),
        "macro_f1": float(per_class.mean()),
        "not_measured": sorted(set(CATEGORIES) - set(present)),
        "f1": {
            category: {"f1": round(float(f1), 3), "n": truth.count(category)}
            for category, f1 in zip(present, per_class)
        },
    }
    # AI-NTC-02: a missed cancellation sends a student to a class that is not happening
    for kind, category in (("class_cancel", "class_change"), ("exam_change", "exam")):
        hits = [p == category for r, p in zip(rows, predicted) if r["urgent"] == kind]
        report[f"{kind}_recall"] = {
            "recall": float(np.mean(hits)) if hits else None,
            "n": len(hits),
            "range": wilson(sum(hits), len(hits)),
        }
    bangla = [
        p == r["category"] for r, p in zip(rows, predicted) if is_bangla(r["title"])
    ]
    report["bangla_accuracy"] = {
        "accuracy": float(np.mean(bangla)) if bangla else None,
        "n": len(bangla),
    }
    return report


def cross_validate(rows, train, extra):
    """Each notice is scored by a model that never saw it. One score table per shuffle."""
    tables = []
    truth = [row["category"] for row in rows]
    # A category with fewer rows than folds cannot be stratified, so it is grouped here
    common = {c for c, n in Counter(truth).items() if n >= FOLDS}
    strata = [c if c in common else "rare" for c in truth]
    for seed in CV_SEEDS:
        table = np.zeros((len(rows), len(CATEGORIES)))
        folds = StratifiedKFold(FOLDS, shuffle=True, random_state=seed)
        for fit_rows, held_out in folds.split(rows, strata):
            chosen = [rows[i] for i in fit_rows] + extra
            predict = train(
                [row["text"] for row in chosen], [row["category"] for row in chosen]
            )
            table[held_out] = predict([rows[i]["text"] for i in held_out])
        tables.append(table)
    return tables


def summary(runs):
    def mean(pick):
        values = [pick(run) for run in runs if pick(run) is not None]
        return round(float(np.mean(values)), 3) if values else None

    return {
        "macro_f1": mean(lambda r: r["macro_f1"]),
        "accuracy": mean(lambda r: r["accuracy"]),
        "class_cancel_recall": mean(lambda r: r["class_cancel_recall"]["recall"]),
        "exam_change_recall": mean(lambda r: r["exam_change_recall"]["recall"]),
        "bangla_accuracy": mean(lambda r: r["bangla_accuracy"]["accuracy"]),
        "f1": {
            category: mean(lambda r: r["f1"].get(category, {}).get("f1"))
            for category in CATEGORIES
        },
    }


def bangla_check(train, older, extra):
    """A rough check, by the template author, that counts toward nothing.

    Only 2 of the older notices are in Bangla, so cross-validation cannot show this at all.
    """
    with BANGLA_CHECK.open(encoding="utf-8", newline="") as sheet:
        rows = list(csv.DictReader(sheet))
    chosen = older + extra
    predict = train(
        [row["text"] for row in chosen], [row["category"] for row in chosen]
    )
    predicted = decide(predict([row["text"] for row in rows]), THRESHOLD)
    return round(
        float(np.mean([p == row["category"] for p, row in zip(predicted, rows)])), 3
    )


def compare(train, name):
    older, newest = split(load())
    extra = synthetic()
    print(
        f"{len(older)} older, {len(newest)} newest (not used here), {len(extra)} synthetic"
    )
    print(Counter(row["category"] for row in older))
    keyword = scores(older, [row["keyword_category"] for row in older])
    majority = Counter(row["category"] for row in older).most_common(1)[0][0]
    tables = cross_validate(older, train, extra)
    report = {
        "majority": summary([scores(older, [majority] * len(older))]),
        "keywords": summary([keyword]),
        name: {
            f"threshold {threshold}": summary(
                [scores(older, decide(table, threshold)) for table in tables]
            )
            for threshold in THRESHOLDS
        },
        "bangla_check": bangla_check(train, older, extra),
    }
    print(json.dumps(report, indent=2, ensure_ascii=False))


def ship():
    """The shipped model learns from every notice. The threshold stays from the older ones."""
    rows = load() + synthetic()
    embed = embedder(Network(EMBEDDER))
    model = vector_model().fit(
        embed([row["text"] for row in rows]), [row["category"] for row in rows]
    )
    joblib.dump(
        {
            "model": model,
            "threshold": THRESHOLD,
            "sklearn": sklearn.__version__,
            "embedder_sha256": sha256(EMBEDDER / NETWORK_FILE),
        },
        GENERATED / "notice.joblib",
    )
    print(f"Saved a model trained on {len(rows)} rows")


def copied_lines(extra, newest):
    """Training lines that repeat a test notice word for word, which would flatter a score."""
    tests = [" ".join(normalize(row["text"]).split()) for row in newest]
    copied = []
    for row in extra:
        words = normalize(row["text"]).split()
        pieces = (
            " ".join(words[i : i + COPY_WORDS])
            for i in range(len(words) - COPY_WORDS + 1)
        )
        if any(piece in text for piece in pieces for text in tests):
            copied.append(row["text"])
    return copied


def served(rows, predicted):
    """What the collector stores: the website's Exam Schedule section beats the model."""
    return [
        "exam" if "/exam_schedule/" in row["original_url"] else category
        for row, category in zip(rows, predicted)
    ]


def test(again=False):
    """The look at the newest notices. Run it for a finished model, and change nothing after."""
    looks = json.loads(REPORT.read_text("utf-8"))["looks"] if REPORT.exists() else 0
    if looks and not again:
        raise SystemExit("The newest notices have had their look. See notice-report.json.")
    older, newest = split(load())
    extra = synthetic()
    copied = copied_lines(extra, newest)
    if copied:
        raise SystemExit("These training lines copy a test notice:\n" + "\n".join(copied))
    chosen = older + extra
    text = [row["text"] for row in chosen]
    category = [row["category"] for row in chosen]
    check = [row["text"] for row in newest]
    majority = Counter(row["category"] for row in older).most_common(1)[0][0]
    tfidf = decide(fit_tfidf(text, category)(check), THRESHOLD)
    vectors = decide(
        fit_vectors(embedder(Network(EMBEDDER)))(text, category)(check), THRESHOLD
    )
    report = {
        "note": "Labels have no second human labeller yet, so these scores are not final.",
        "looks": looks + 1,
        "majority": scores(newest, [majority] * len(newest)),
        "keywords": scores(newest, [row["keyword_category"] for row in newest]),
        "tfidf_lr": scores(newest, tfidf),
        "embeddings_lr": scores(newest, vectors),
        "embeddings_lr_as_served": scores(newest, served(newest, vectors)),
    }
    REPORT.write_text(json.dumps(report, indent=2, ensure_ascii=False) + "\n", "utf-8")
    print(json.dumps(report, indent=2, ensure_ascii=False))


def kappa():
    """Cohen's kappa: how far two labellers agree beyond what chance alone would give."""
    with LABELS.open(encoding="utf-8", newline="") as sheet:
        first = {row["content_hash"]: row["category"] for row in csv.DictReader(sheet)}
    with SECOND_LABELS.open(encoding="utf-8-sig", newline="") as sheet:
        second = [row for row in csv.DictReader(sheet) if row["category"].strip()]
    if not second:
        raise SystemExit("No second labels yet")
    score = cohen_kappa_score(
        [first[row["content_hash"]] for row in second],
        [row["category"].strip() for row in second],
    )
    print(f"Cohen's kappa on {len(second)} notices: {score:.3f} (needs 0.75)")


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--compare", action="store_true")
    parser.add_argument("--kappa", action="store_true")
    parser.add_argument("--ship", action="store_true")
    parser.add_argument("--test", action="store_true")
    parser.add_argument("--again", action="store_true")
    parser.add_argument("--base")
    parser.add_argument("--epochs", type=int, default=6)
    parser.add_argument("--lr", type=float, default=3e-5)
    parser.add_argument("--batch", type=int, default=16)
    args = parser.parse_args()

    if args.kappa:
        kappa()
    elif args.ship:
        ship()
    elif args.test:
        test(args.again)
    elif args.base:
        compare(
            fit_transformer(args.base, args.epochs, args.lr, args.batch, 13), args.base
        )
    elif args.compare:
        compare(fit_tfidf, "tfidf_lr")
        compare(fit_vectors(embedder(Network(EMBEDDER))), "embeddings_lr")


if __name__ == "__main__":
    main()
