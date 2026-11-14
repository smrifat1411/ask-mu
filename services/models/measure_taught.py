"""Measure the score at which a taught question may answer a new one (Batch 19c).

An admin teaches a missed question its row, and the question is kept with the row as an
extra search vector. A new question then meets the taught one question to question, and
those scores run higher than question to row, so the 0.60 of ask_mu_search_content does
not carry over. This scores every pair of questions with the serving embedder, the taught
one embedded as a query and as a passage, and finds where pairs of different topics stop.

Same topic is not same answer (BBA and MBA fees share a topic), so the threshold sits
where different topics stop, not where same topics start.

Found on 2026-11-14: as a passage, the taught question misses even itself without its "?"
(0.71), so it is kept as a query. As a query, different topics stop at 0.92 on the
stand-in and 0.95 on the template lines, so the chat takes 0.95. A swapped department
("eee er fee koto pore?" against a taught "cse er fee koto pore?", 0.985) passes any
threshold, so the chat also asks for the same departments and level (REWORDINGS).

Questions are synthetic or from the template author, so nothing here counts toward a
target. Measure again on real taught questions.
Usage: uv run measure_taught.py
"""

import json
from itertools import permutations

import numpy as np

from evaluate import STAND_IN, read_sheet
from predict import GENERATED, Network
from text import OUT_OF_SCOPE, passage_text, query_text

REPORT = GENERATED / "taught-report.json"
TEMPLATE_LINES = 400  # validation lines, spread over every topic
SHOWN = (0.84, 0.86, 0.88, 0.89, 0.90, 0.91, 0.92, 0.94, 0.95)

# A taught question and new ones: rewordings, and near ones that need another answer
REWORDINGS = {
    "hostel e seat ase?": [
        "Hostel e seat ase",
        "hostel e seat ache?",
        "hostel seat ase?",
        "hostel e room ase?",
    ],
    "ক্যান্টিন কয়টায় খোলে?": ["ক্যান্টিন কয়টায় খোলে", "ক্যান্টিন কখন খোলে?", "লাইব্রেরি কয়টায় খোলে?"],
    "cse er fee koto pore?": [
        "cse er fee koto?",
        "eee er fee koto pore?",
        "cse te porte koto taka lage?",
    ],
}


def cosine(vectors):
    unit = vectors / np.linalg.norm(vectors, axis=1, keepdims=True)
    return unit


def pairs(questions, embed):
    """Scores of same-topic and different-topic pairs, a query against a taught one."""
    queries = cosine(np.array([embed(query_text(q)) for q, _ in questions]))
    taught = {
        "query": queries,
        "passage": cosine(np.array([embed(passage_text(q)) for q, _ in questions])),
    }
    found = {}
    for kind, vectors in taught.items():
        same, different = [], []
        # Either question of a pair can be the taught one, and as a passage the score differs
        for a, b in permutations(range(len(questions)), 2):
            score = float(queries[a] @ vectors[b])
            ta, tb = questions[a][1], questions[b][1]
            if ta != tb:
                different.append(score)
            # Two out-of-scope questions are not the same question
            elif ta != OUT_OF_SCOPE:
                same.append(score)
        found[kind] = (np.array(same), np.array(different))
    return found


def summary(same, different):
    stop = float(different.max())
    return {
        "same_pairs": len(same),
        "different_pairs": len(different),
        "different_max": round(stop, 4),
        "different_p999": round(float(np.quantile(different, 0.999)), 4),
        "same_median": round(float(np.median(same)), 4),
        "same_at_or_above_stop": round(float((same > stop).mean()), 4),
        "at": {
            f"{t:.2f}": {
                "same_pass": round(float((same >= t).mean()), 4),
                "different_pass": int((different >= t).sum()),
            }
            for t in SHOWN
        },
    }


def template_lines():
    rows = [
        json.loads(line)
        for line in (GENERATED / "questions.jsonl").open(encoding="utf-8")
    ]
    rows = [r for r in rows if r["split"] == "validation" and not r["augmented"]]
    step = max(1, len(rows) // TEMPLATE_LINES)
    return [(r["text"], r["topic"]) for r in rows[::step]]


def main():
    embed = Network(GENERATED / "embedder")
    sets = {
        "standin": [(r["question"], r["topic"]) for r in read_sheet(STAND_IN)],
        "templates": template_lines(),
    }
    report = {"rewordings": {}}
    for taught, asked in REWORDINGS.items():
        for kind, form in (("query", query_text), ("passage", passage_text)):
            vector = cosine(np.array([embed(form(taught))]))[0]
            report["rewordings"][f"{taught} ({kind})"] = {
                q: round(float(cosine(np.array([embed(query_text(q))]))[0] @ vector), 3)
                for q in [taught.rstrip("?"), *asked]
            }
    for name, questions in sets.items():
        report[name] = {
            kind: summary(*scores) for kind, scores in pairs(questions, embed).items()
        }
        report[name]["questions"] = len(questions)
    REPORT.write_text(json.dumps(report, indent=2), "utf-8")
    print(json.dumps(report, indent=2))


if __name__ == "__main__":
    main()
