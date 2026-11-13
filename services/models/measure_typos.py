"""How much typing mistakes cost: the stand-in questions, clean and with typos (Batch 18).

Each question gets one, then two, mistakes of the kinds people make: a letter left out,
two letters swapped, a letter doubled, a key's neighbour in Latin script, and in Bangla
the letters people confuse (ি and ী, স, শ and ষ, ...). The mistakes are seeded by the
question, so every run makes the same ones and two runs compare.

It measures the path a message takes: understand, then content search with the reading
understand chose, as typed and with the speller (spelling.py). Questions are from the
template author and the mistakes are made up, so this counts toward nothing.
Usage: uv run measure_typos.py
"""

import hashlib
import json
import random
import re
from collections import Counter
from dataclasses import replace

import numpy as np

from evaluate import STAND_IN, read_sheet
from measure_content import (
    MEASURED_KINDS,
    NO_TOPIC,
    THRESHOLD,
    answer,
    embed_rows,
    keep_topic,
    load_rows,
    search_scores,
)
from predict import GENERATED, load
from text import normalize
from train import dataset_rows

REPORT = GENERATED / "typos-report.json"
LEVELS = (0, 1, 2)
MIN_WORD = 4  # people rarely slip on a short word, and a slip there makes another word

NEIGHBOURS = dict(
    zip(
        "qwertyuiopasdfghjklzxcvbnm",
        "wa qes wrd etf ryg tuh yij uok ipl ol qwsz awedxz serfcx drtgvc ftyhbv gyujnb "
        "huikmn jiolm kop asx zsdc xdfv cfgb vghn bhjm njk".split(),
        strict=True,
    )
)
CONFUSED = ("িী", "ুূ", "সশষ", "নণ", "জয", "রড়", "ইঈ", "উঊ")
BANGLA_SWAP = {letter: group for group in CONFUSED for letter in group}
LATIN = re.compile("[a-z]+")


def slip(word, rng):
    """One mistake in one word."""
    letters = list(word)
    at = rng.randrange(1, len(letters) - 1)  # the first letter is rarely wrong
    if not LATIN.fullmatch(word):
        swappable = [i for i, letter in enumerate(letters) if letter in BANGLA_SWAP]
        if swappable and rng.random() < 0.7:
            at = rng.choice(swappable)
            letters[at] = rng.choice(BANGLA_SWAP[letters[at]].replace(letters[at], ""))
            return "".join(letters)
        kind = rng.choice(("drop", "swap"))
    else:
        kind = rng.choice(("drop", "swap", "double", "neighbour"))
    if kind == "drop":
        del letters[at]
    elif kind == "swap":
        letters[at], letters[at + 1] = letters[at + 1], letters[at]
    elif kind == "double":
        letters.insert(at, letters[at])
    else:
        letters[at] = rng.choice(NEIGHBOURS.get(letters[at], letters[at]))
    return "".join(letters)


def with_typos(text, count):
    """The same mistakes for the same question on every run."""
    rng = random.Random(hashlib.sha256(text.encode()).digest())
    words = text.split(" ")
    long = [i for i, word in enumerate(words) if len(word) >= MIN_WORD]
    for i in rng.sample(long, min(count, len(long))):
        words[i] = slip(words[i], rng)
    return " ".join(words)


def share(hits, total):
    return f"{hits}/{total} ({hits / total:.0%})" if total else "0/0"


def main():
    models = load()
    every_row = load_rows()
    rows = [row for row in every_row if row["kind"] in MEASURED_KINDS]
    row_topics = np.array([row["topic"] or NO_TOPIC for row in rows])
    vectors = embed_rows(models, rows)
    # The chat answers bus questions with the bus rows and notices, never by search
    searched = set(row_topics) - {NO_TOPIC, "next_bus", "live_bus", "bus_route"}

    every_question, _ = dataset_rows()
    served = {"as typed": replace(models, speller=None), "corrected": models}
    trained = {normalize(row["text"]) for row in every_question}
    questions = [
        row for row in read_sheet(STAND_IN) if normalize(row["question"]) not in trained
    ]
    truth = np.array([row["topic"] for row in questions])
    styles = np.array([row["language_style"] for row in questions])
    content = np.isin(truth, list(searched))

    report = {
        "note": "Made-up mistakes on the template author's questions. Counts toward "
        "nothing.",
        "questions": len(questions),
        "threshold": THRESHOLD,
    }
    for level, name in [(level, name) for level in LEVELS for name in served]:
        texts = [with_typos(row["question"], level) for row in questions]
        results = [served[name].understand(text) for text in texts]
        topic = np.array([result["topic"] for result in results])
        confident = np.array([result["confident"] for result in results])
        right = topic == truth
        routed = keep_topic(
            search_scores(
                models,
                np.array([result["reading"] for result in results])[content],
                vectors,
            ),
            row_topics,
            topic[content],
        )
        top, row_right = answer(routed, row_topics, truth[content])
        arrives = (confident & np.isin(topic, list(searched)))[content]
        answered = arrives & (top >= THRESHOLD)
        report[f"{level} typos, {name}"] = {
            "topic right": share(int(right.sum()), len(right)),
            "topic right and confident": share(
                int((right & confident).sum()), len(right)
            ),
            "by style, right and confident": {
                style: share(
                    int((right & confident)[styles == style].sum()),
                    int((styles == style).sum()),
                )
                for style in sorted(set(styles))
            },
            "content questions answered right": share(
                int((answered & row_right).sum()), int(content.sum())
            ),
            "content questions answered wrong": share(
                int((answered & ~row_right).sum()), int(content.sum())
            ),
            "examples": (
                [
                    {"text": texts[i], "expected": truth[i], "got": topic[i]}
                    for i in np.flatnonzero(~(right & confident))[:12]
                ]
                if level and name == "corrected"
                else []
            ),
        }
        report[f"{level} typos, {name}"]["wrong topics"] = dict(
            Counter(f"{truth[i]} -> {topic[i]}" for i in np.flatnonzero(~right))
        )

    REPORT.write_text(json.dumps(report, indent=2, ensure_ascii=False) + "\n", "utf-8")
    print(json.dumps(report, indent=2, ensure_ascii=False))


if __name__ == "__main__":
    main()
