"""Score the models on the real test set. Only these scores count (AI spec, section 9).

  uv run evaluate.py --check   check the sheet while it is being written, shows no scores
  uv run evaluate.py --lock    check it strictly and lock it
  uv run evaluate.py --relock  lock a deliberately extended sheet (AI spec, section 9)
  uv run evaluate.py           score. Needs a locked sheet and a model trained after the lock
  uv run evaluate.py --stand-in   rough check on standin_questions.csv. Counts toward nothing

Every look at the scores teaches you something about the test set, so score only to
judge a finished model. Never change a model because of one question here.
"""

import csv
import json
import math
import sys
from collections import Counter, defaultdict

from generate import DATASET
from predict import GENERATED, load
from text import MAX_TEXT, OUT_OF_SCOPE, STYLES, TOPICS, is_bangla, normalize
from train import TEST_SET, keyword_topic, sha256

LOCK = TEST_SET.with_suffix(".sha256")
STAND_IN = TEST_SET.with_name("standin_questions.csv")
STAND_IN_WRITER = "S"
COLUMNS = ["question", "topic", "language_style", "writer"]
WRITERS = set("ABCD")
PER_TOPIC = 5
OUT_OF_SCOPE_QUESTIONS = 20
MIN_WRITERS_PER_TOPIC = 2

TARGETS = {
    "AI-QST-01 overall": 0.90,
    "AI-QST-01 each style": 0.85,
    "AI-QST-02 answered correctly": 0.95,
    "AI-QST-03 out of scope declined": 0.90,
    "AI-LNG-01 language style": 0.97,
}


def read_sheet(path):
    with path.open(encoding="utf-8-sig", newline="") as sheet:
        reader = csv.DictReader(sheet)
        if reader.fieldnames != COLUMNS:
            raise SystemExit(f"Columns must be {COLUMNS}, found {reader.fieldnames}")
        return [{key: (row[key] or "").strip() for key in COLUMNS} for row in reader]


def problems(rows, writers=WRITERS):
    """Mistakes in the sheet that would make a score mean the wrong thing."""
    found, seen = [], {}
    for line, row in enumerate(rows, 2):
        text = row["question"]
        key = normalize(text)
        if not text or len(text) > MAX_TEXT:
            found.append(f"line {line}: question must be 1 to {MAX_TEXT} characters")
        if row["topic"] not in TOPICS:
            found.append(f"line {line}: unknown topic {row['topic']!r}")
        if row["language_style"] not in STYLES:
            found.append(
                f"line {line}: unknown language_style {row['language_style']!r}"
            )
        elif is_bangla(text) != (row["language_style"] == "bangla"):
            found.append(f"line {line}: language_style does not match the script")
        if row["writer"] not in writers:
            found.append(f"line {line}: writer must be A, B, C or D")
        if key in seen:
            found.append(f"line {line}: same question as line {seen[key]}")
        seen.setdefault(key, line)
    return found


def coverage_gaps(rows):
    """What a finished sheet still needs. Fine while writing, not fine when locking."""
    counts = Counter(row["topic"] for row in rows)
    writers = defaultdict(set)
    for row in rows:
        writers[row["topic"]].add(row["writer"])

    gaps = []
    for topic in TOPICS:
        wanted = OUT_OF_SCOPE_QUESTIONS if topic == OUT_OF_SCOPE else PER_TOPIC
        if counts[topic] < wanted:
            gaps.append(f"{topic}: {counts[topic]} of {wanted} questions")
        if len(writers[topic]) < MIN_WRITERS_PER_TOPIC:
            gaps.append(
                f"{topic}: {len(writers[topic])} writer, needs {MIN_WRITERS_PER_TOPIC}"
            )
    missing = [
        style for style in STYLES if not any(r["language_style"] == style for r in rows)
    ]
    gaps += [f"no {style} questions" for style in missing]
    return gaps


def wilson(hits, total):
    """A 95% range for a score, since a few questions cannot pin down a percentage."""
    if not total:
        return (0.0, 0.0)
    z, share = 1.96, hits / total
    centre = (share + z * z / (2 * total)) / (1 + z * z / total)
    spread = z * math.sqrt(share * (1 - share) / total + z * z / (4 * total * total))
    spread /= 1 + z * z / total
    return (centre - spread, centre + spread)


def measure(hits):
    """Score, count and range for a list of right or wrong answers."""
    total, right = len(hits), int(sum(hits))
    low, high = wilson(right, total)
    return {
        "score": right / total if total else 0.0,
        "n": total,
        "low": low,
        "high": high,
    }


def score(rows, models):
    truth = [row["topic"] for row in rows]
    styles = [row["language_style"] for row in rows]
    results = [models.understand(row["question"]) for row in rows]
    served = [result["topic"] for result in results]
    # The baseline always runs too, because a new model must beat it (AI-GEN-03)
    tfidf = [str(models.intent.predict([row["question"]])[0]) for row in rows]

    def slices(predicted):
        right = [p == t for p, t in zip(predicted, truth)]
        report = {"overall": measure(right)}
        for style in STYLES:
            report[style] = measure([r for r, s in zip(right, styles) if s == style])
        return report

    answered = [
        (result["topic"] == t)
        for result, t in zip(results, truth)
        if result["confident"] and result["topic"] != OUT_OF_SCOPE
    ]
    declined = [
        result["topic"] == OUT_OF_SCOPE or not result["confident"]
        for result, t in zip(results, truth)
        if t == OUT_OF_SCOPE
    ]
    language = [r["language"] == s for r, s in zip(results, styles)]
    latin = [hit for hit, s in zip(language, styles) if s != "bangla"]
    latin_styles = Counter(s for s in styles if s != "bangla")
    common_style = latin_styles.most_common(1)[0][0] if latin_styles else None

    majority = models.run["majority_topic"]
    return {
        "network_serves": bool(models.topics),
        "models": {
            "majority": slices([majority] * len(rows)),
            "keywords": slices([keyword_topic(row["question"]) for row in rows]),
            "tfidf_lr": slices(tfidf),
            "served": slices(served),
        },
        "answered": measure(answered),
        "answered_share": len(answered) / len(rows),
        "out_of_scope_declined": measure(declined),
        "language": measure(language),
        "language_latin_only": measure(latin),
        "language_majority_baseline": measure(
            [s == common_style for s in styles if s != "bangla"]
        ),
    }


def line(label, result):
    return (
        f"{label:<34}{result['score']:7.1%}   n={result['n']:<4}"
        f"range {result['low']:.0%} to {result['high']:.0%}"
    )


def show(report):
    for name, slices in report["models"].items():
        print(f"\n{name}")
        for label, result in slices.items():
            print("  " + line(label, result))
    print()
    print(line("Answered correctly", report["answered"]))
    print(f"{'Share of questions answered':<34}{report['answered_share']:7.1%}")
    print(line("Out of scope declined", report["out_of_scope_declined"]))
    print(line("Language style, all", report["language"]))
    print(line("Language style, Latin text only", report["language_latin_only"]))
    print(line("  always the commonest style", report["language_majority_baseline"]))


def replaces_baseline(served, baseline):
    """AI-GEN-03: better overall, and no language style gets worse."""
    return served["overall"]["score"] > baseline["overall"]["score"] and all(
        served[style]["score"] >= baseline[style]["score"] for style in STYLES
    )


def show_targets(report):
    model = report["models"]["served"]
    checks = {
        "AI-QST-01 overall": model["overall"],
        "AI-QST-01 each style": min(
            (model[s] for s in STYLES), key=lambda r: r["score"]
        ),
        "AI-QST-02 answered correctly": report["answered"],
        "AI-QST-03 out of scope declined": report["out_of_scope_declined"],
        # The script rule settles Bangla, so only Latin text can show the model's skill
        "AI-LNG-01 language style": report["language_latin_only"],
    }
    print("\nTargets")
    for name, result in checks.items():
        verdict = "pass" if result["score"] >= TARGETS[name] else "FAIL"
        print(f"  {verdict}  {name}: {result['score']:.1%} (needs {TARGETS[name]:.0%})")
    beaten = all(
        model["overall"]["score"] > report["models"][baseline]["overall"]["score"]
        for baseline in ("majority", "keywords")
    ) and (
        report["language_latin_only"]["score"] > report["language_majority_baseline"]["score"]
    )
    print(f"  {'pass' if beaten else 'FAIL'}  AI-GEN-01 both models beat their baselines")
    if report["network_serves"]:
        earned = replaces_baseline(model, report["models"]["tfidf_lr"])
        print(f"  {'pass' if earned else 'FAIL'}  AI-GEN-03 served model beats TF-IDF in every style")


def stand_in():
    """A rough check that counts toward nothing, so it gives no target verdicts.

    One author wrote these questions and the templates, so expect real scores to be
    lower. An exact match with the training data would only test memory.
    """
    rows = read_sheet(STAND_IN)
    found = problems(rows, {STAND_IN_WRITER})
    if found:
        raise SystemExit("\n".join(found))
    with DATASET.open(encoding="utf-8") as dataset:
        trained = {normalize(json.loads(row)["text"]) for row in dataset}
    fresh = [row for row in rows if normalize(row["question"]) not in trained]

    print("STAND-IN CHECK. Not the real test set. Counts toward no target.")
    print(f"Left out {len(rows) - len(fresh)} of {len(rows)} that match training data.")
    report = score(fresh, load())
    (GENERATED / "standin-report.json").write_text(
        json.dumps(report, indent=2) + "\n", "utf-8"
    )
    show(report)


def main():
    mode = sys.argv[1] if len(sys.argv) > 1 else None
    if mode == "--stand-in":
        stand_in()
        return

    rows = read_sheet(TEST_SET)
    found = problems(rows)
    gaps = coverage_gaps(rows)

    if mode == "--check":
        print(f"{len(rows)} questions, {len(found)} mistakes, {len(gaps)} gaps")
        print("\n".join(found + gaps))
        return
    if found:
        raise SystemExit("\n".join(found))

    if mode in ("--lock", "--relock"):
        if gaps:
            raise SystemExit("\n".join(gaps))
        if (
            mode == "--lock"
            and LOCK.exists()
            and LOCK.read_text("utf-8").strip() != sha256(TEST_SET)
        ):
            raise SystemExit(
                "This sheet differs from the locked one. Never edit a question because "
                "a model missed it. To extend the set on purpose, use --relock."
            )
        LOCK.write_text(sha256(TEST_SET) + "\n", "utf-8")
        print(f"Locked {len(rows)} questions. Now run train.py, then evaluate.py.")
        return

    if not LOCK.exists():
        raise SystemExit(
            "The test set is not locked yet. Run evaluate.py --lock first."
        )
    if LOCK.read_text("utf-8").strip() != sha256(TEST_SET):
        raise SystemExit("The test set changed after it was locked.")
    models = load()
    if models.run["test_set_sha256"] != sha256(TEST_SET):
        raise SystemExit("This model was trained before the lock. Run train.py first.")
    if models.topics and models.topics.meta["test_set_sha256"] != sha256(TEST_SET):
        raise SystemExit(
            "This network was trained before the lock. Run finetune.py --ship first."
        )

    report = score(rows, models)
    (GENERATED / "test-report.json").write_text(
        json.dumps(report, indent=2) + "\n", "utf-8"
    )
    show(report)
    show_targets(report)


if __name__ == "__main__":
    main()
