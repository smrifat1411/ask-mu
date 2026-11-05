"""Compare TF-IDF, a fine-tuned network and the two together, on the same splits.

AI-GEN-03 lets a new model replace the old one only if it is better and no language
style gets worse. One split can flatter either side, so this averages several.
Run finetune.py for each seed first. Synthetic scores count toward no target.
Usage: uv run compare_models.py <run name without the seed> <seed> <seed> ...
  uv run compare_models.py "intfloat_multilingual-e5-small-seed{}-e8-lr0.0001" 13 14 15
"""

import json
import sys

import numpy as np

from generate import build, parse
from predict import GENERATED, average
from text import TOPICS
from train import (
    C_VALUES,
    INTENT_NGRAMS,
    accuracy,
    report,
    text_model,
    without_test_questions,
)

EXPERIMENTS = GENERATED / "experiments"
MEASURES = {
    "overall": lambda r: r["validation"]["overall"],
    "banglish": lambda r: r["validation"]["banglish"],
    "bangla": lambda r: r["validation"]["bangla"],
    "english": lambda r: r["validation"]["english"],
    "coverage": lambda r: r["validation_coverage"],
    "declined": lambda r: r["validation_out_of_scope_declined"],
    "threshold": lambda r: r["threshold"],
}


def tfidf_scores(train, validation):
    """The baseline with its own best setting, its columns in TOPICS order."""
    text = [row["text"] for row in train]
    topic = [row["topic"] for row in train]
    fitted = [text_model(INTENT_NGRAMS, c).fit(text, topic) for c in C_VALUES]
    check = [row["text"] for row in validation]
    truth = [row["topic"] for row in validation]
    best = max(fitted, key=lambda model: accuracy(truth, model.predict(check)))
    columns = [list(best.classes_).index(topic) for topic in TOPICS]
    return best.predict_proba(check)[:, columns]


def main():
    pattern, seeds = sys.argv[1], [int(seed) for seed in sys.argv[2:]]
    labels = list(TOPICS)
    runs = {"tfidf": [], "network": [], "both": []}
    for seed in seeds:
        rows = without_test_questions(build(parse(), seed))
        train = [row for row in rows if row["split"] == "train"]
        validation = [row for row in rows if row["split"] == "validation"]
        network = np.load(EXPERIMENTS / f"{pattern.format(seed)}.npy")
        tfidf = tfidf_scores(train, validation)
        for name, scores in (
            ("tfidf", tfidf),
            ("network", network),
            ("both", average(tfidf, network)),
        ):
            runs[name].append(report(validation, scores, labels))

    summary = {
        name: {
            measure: round(float(np.mean([pick(run) for run in reports])), 4)
            for measure, pick in MEASURES.items()
        }
        for name, reports in runs.items()
    }
    for name, reports in runs.items():
        summary[name]["overall_by_seed"] = [
            round(run["validation"]["overall"], 3) for run in reports
        ]
    text = json.dumps(summary, indent=2)
    (EXPERIMENTS / "comparison.json").write_text(text + "\n", "utf-8")
    print(text)


if __name__ == "__main__":
    main()
