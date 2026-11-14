"""Measure which lines of an answer the chat shows first (Batch 19d).

Hand-written questions on real rows, each with the lines that answer it, and follow-ons:
a short message after an answer, with the row it should take, or none. Compared:

- embedder: each line (with its heading) against the question, the serving embedder;
- words: lines.pick, the question's words that are rare in the row;
- hybrid: the embedder plus 0.15 of the word score, as on the prototype's scratch run.

A question is right when a line it needs is shown first and nothing is hidden that the
question asked for; a general question ("transcript fee koto?") is right when no line is
picked, since the whole answer then shows. Hand-written by the template author, so this
counts toward nothing. Measure again on real questions.
Usage: uv run measure_lines.py
"""

import json
from pathlib import Path

import numpy as np

from lines import follows_on, lines_of, pick, shared, views
from predict import GENERATED, load

REPORT = GENERATED / "lines-report.json"
CONTENT = Path(__file__).parent.parent / "collectors" / "content"

# (row, question, the lines that answer it by their start in English; None: general)
CASES = [
    ("fees-undergraduate", "cse er fee koto?", ["• B.Sc. in CSE"]),
    ("fees-undergraduate", "What is the admission fee?", ["• Admission Fee"]),
    ("fees-undergraduate", "সিএসই-র মাসিক ফি কত?", ["• B.Sc. in CSE"]),
    ("fees-undergraduate", "registration fee koto?", ["• Registration Fee"]),
    ("fees-undergraduate", "BBA monthly fee?", ["• BBA"]),
    ("fees-undergraduate", "ভর্তি ফি কত?", ["• Admission Fee"]),
    ("fees-undergraduate", "llb er monthly kisti koto?", ["• LLB"]),
    ("fees-undergraduate", "What are the undergraduate tuition fees?", None),
    ("service-transcript-apply", "transcript fee koto?", None),
    (
        "service-transcript-apply",
        "urgent transcript fee?",
        ["• Urgent delivery (Transcript)"],
    ),
    (
        "service-transcript-apply",
        "জরুরি ট্রান্সক্রিপ্ট কত দিনে পাব?",
        ["• Urgent delivery (Transcript)"],
    ),
    (
        "service-transcript-apply",
        "How do I apply for a transcript?",
        ["• Download", "• Fill it up"],
    ),
    ("service-transcript-apply", "transcript form kothay pabo?", ["• Download"]),
    (
        "service-transcript-apply",
        "PPC and transcript fee?",
        ["• Normal delivery (PPC", "• Urgent delivery (PPC"],
    ),
    (
        "scholarship-entry-merit",
        "golden 5 pele waiver koto?",
        ["• GPA 10 (SSC & HSC), both", "• GPA 10 (SSC & HSC), one"],
    ),
    ("scholarship-entry-merit", "GPA 9 scholarship?", ["• GPA 9"]),
    ("scholarship-entry-merit", "জিপিএ ৯ হলে বৃত্তি কত?", ["• GPA 9"]),
    (
        "scholarship-entry-merit",
        "can merit scholarship holders get sibling waiver?",
        ["Merit Scholarship awardees"],
    ),
    ("service-library-hours", "library kokhon khola thake?", None),
    ("service-library-hours", "Is the library open on Friday?", ["• Friday"]),
    ("service-library-hours", "লাইব্রেরি শুক্রবার খোলা?", ["• Friday"]),
    ("service-library-hours", "where is the library?", ["The Central Library"]),
    ("service-library-hours", "library capacity koto?", ["The Central Library"]),
]

# (the row of the answer before, a message that found nothing alone, the lines; None: no)
FOLLOW_ONS = [
    ("service-transcript-apply", "urgent hole?", ["• Urgent delivery (Transcript)"]),
    ("service-transcript-apply", "জরুরি হলে?", ["• Urgent delivery (Transcript)"]),
    ("service-library-hours", "friday?", ["• Friday"]),
    ("service-library-hours", "শুক্রবার?", ["• Friday"]),
    ("fees-undergraduate", "And for EEE?", ["• B.Sc. in EEE"]),
    ("fees-undergraduate", "eee er?", ["• B.Sc. in EEE"]),
    ("scholarship-entry-merit", "gpa 9 hole?", ["• GPA 9"]),
    ("service-transcript-apply", "What is the hostel fee?", None),
    ("fees-undergraduate", "library kokhon khola?", None),
    ("service-library-hours", "who is the vc?", None),
    ("service-transcript-apply", "thanks", None),
    ("fees-undergraduate", "ok", None),
    ("fees-undergraduate", "mba fee koto?", None),
]


def rows():
    found = {}
    for path in sorted(CONTENT.glob("*.jsonl")):
        for line in path.read_text("utf-8").splitlines():
            row = json.loads(line)
            found[row["key"]] = row
    return found


def texts(row, models):
    """As the chat reads it under each style: English first, then Bangla and Banglish."""
    english, bangla = row["body_en"], row["body_bn"]
    return {
        "english": [english, bangla],
        "bangla": [bangla, english],
        "banglish": [models.to_banglish(bangla), bangla, english],
    }


def style(question):
    if any("ঀ" <= c <= "৿" for c in question):
        return "bangla"
    return (
        "banglish"
        if any(
            w in question.lower().split()
            for w in ("koto", "er", "pele", "pabo", "kokhon", "hole")
        )
        else "english"
    )


def embedder_pick(models, question, body, weight):
    """Lines within 0.03 of the best by the embedder, plus `weight` of the word score."""
    lines = lines_of(body)
    asked = np.array(models.embed(question, "query"))
    scores = np.array(
        [
            np.dot(
                asked,
                models.embed(
                    text if head is None else f"{lines[head][0]} {text}", "passage"
                ),
            )
            for text, head in lines
        ]
    )
    if weight:
        word = np.array(shared(question, [body]))
        if word.max():
            scores = scores + weight * word / word.max()
    best = scores.max()
    return [k for k, score in enumerate(scores) if score >= best - 0.03][:4]


def judge(shown, english, expected):
    if expected is None:
        return not shown
    starts = [english[k][0] for k in shown]
    return bool(shown) and any(any(s.startswith(e) for e in expected) for s in starts)


def main():
    models = load()
    found = rows()
    report = {"cases": [], "follow_ons": []}
    tally = {"embedder": 0, "words": 0, "hybrid": 0}
    for key, question, expected in CASES:
        row = found[key]
        shown_texts = views(texts(row, models)[style(question)])
        english = lines_of(row["body_en"])
        picks = {
            "words": pick(question, shown_texts),
            "embedder": embedder_pick(models, question, row["body_en"], 0),
            "hybrid": embedder_pick(models, question, row["body_en"], 0.15),
        }
        result = {
            name: judge(shown, english, expected) for name, shown in picks.items()
        }
        for name, right in result.items():
            tally[name] += right
        report["cases"].append(
            {
                "question": question,
                "row": key,
                "right": result,
                "words": [english[k][0][:60] for k in picks["words"]],
            }
        )
        print(
            f"{question[:42]:42} "
            + " ".join(f"{n}={'✓' if r else '✗'}" for n, r in result.items()),
            [english[k][0][:30] for k in picks["words"]],
        )
    followed = 0
    for key, question, expected in FOLLOW_ONS:
        row = found[key]
        shown_texts = views(texts(row, models)[style(question)])
        english = lines_of(row["body_en"])
        takes = follows_on(question, shown_texts)
        shown = pick(question, shown_texts) if takes else []
        right = (
            (not takes)
            if expected is None
            else (takes and judge(shown, english, expected))
        )
        followed += right
        report["follow_ons"].append(
            {"question": question, "row": key, "takes": takes, "right": right}
        )
        print(
            f"follow-on {question[:32]:32} takes={takes} {'✓' if right else '✗'}",
            [english[k][0][:30] for k in shown],
        )
    report["tally"] = {
        **tally,
        "of": len(CASES),
        "follow_ons": followed,
        "follow_ons_of": len(FOLLOW_ONS),
    }
    print(report["tally"])
    REPORT.write_text(json.dumps(report, ensure_ascii=False, indent=1), "utf-8")


if __name__ == "__main__":
    main()
