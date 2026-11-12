"""Turn templates.txt into the synthetic question dataset.

Order matters (AI spec, section 2): remove duplicates, then split, then augment the
training set only. Splitting by template means validation holds wording the model has
never seen, not new sentences from a pattern it already learned.

Scores on this data never count toward a target (AI spec, section 9).
Usage: uv run generate.py
"""

import json
import random
import re
from collections import Counter
from pathlib import Path

from text import STYLES, TOPICS, normalize

HERE = Path(__file__).parent
TEMPLATES = HERE / "templates.txt"
DATASET = HERE / "generated" / "questions.jsonl"

SEED = 13
PER_TEMPLATE = 30
VALIDATION_SHARE = 0.2

# Placeholder names and places for training only. Nothing here reaches a user.
SLOTS = {
    "dept": {
        "latin": [
            "cse",
            "eee",
            "swe",
            "data science",
            "bba",
            "economics",
            "english",
            "law",
        ],
        "bangla": [
            "সিএসই",
            "CSE",
            "ইইই",
            "বিবিএ",
            "BBA",
            "ইংরেজি",
            "অর্থনীতি",
            "আইন",
            "সফটওয়্যার ইঞ্জিনিয়ারিং",
        ],
    },
    "batch": {
        "latin": [
            "54th",
            "55th",
            "56th",
            "57th",
            "58th",
            "60th",
            "61st",
            "batch 58",
            "59 batch",
        ],
        "bangla": ["৫৮ ব্যাচ", "৫৫তম ব্যাচ", "৬০ ব্যাচ", "57th", "59th batch"],
    },
    "course": {
        "latin": [
            "data structure",
            "algorithm",
            "database",
            "math 2",
            "physics",
            "accounting",
            "networking",
            "ai",
            "cse 2101",
            "operating system",
            "marketing",
            "statistics",
        ],
        "bangla": [
            "ডাটা স্ট্রাকচার",
            "অ্যালগরিদম",
            "ডাটাবেস",
            "ম্যাথ",
            "ফিজিক্স",
            "অ্যাকাউন্টিং",
            "CSE 2101",
            "নেটওয়ার্কিং",
            "পরিসংখ্যান",
        ],
    },
    "teacher": {
        "latin": [
            "rahman sir",
            "hasan sir",
            "karim sir",
            "ahmed sir",
            "chowdhury sir",
            "islam sir",
            "uddin sir",
            "nasrin mam",
            "sultana mam",
            "akter madam",
            "begum mam",
        ],
        "bangla": [
            "রহমান স্যার",
            "হাসান স্যার",
            "করিম স্যার",
            "আহমেদ স্যার",
            "চৌধুরী স্যার",
            "ইসলাম স্যার",
            "নাসরিন ম্যাম",
            "সুলতানা ম্যাম",
            "আক্তার ম্যাডাম",
        ],
    },
    "office": {
        "latin": [
            "registrar office",
            "accounts office",
            "exam controller office",
            "admission office",
            "it office",
            "proctor office",
            "vc office",
            "department office",
        ],
        "bangla": [
            "রেজিস্ট্রার অফিস",
            "হিসাব শাখা",
            "পরীক্ষা নিয়ন্ত্রকের অফিস",
            "ভর্তি অফিস",
            "আইটি অফিস",
            "প্রক্টর অফিস",
            "ডিপার্টমেন্ট অফিস",
        ],
    },
    "place": {
        "latin": [
            "amberkhana",
            "subidbazar",
            "zindabazar",
            "tilagor",
            "modina market",
            "surma tower",
            "kumarpara",
            "shibgonj",
            "uposhohor",
            "bateshwar",
            "chowhatta",
            "bondor bazar",
        ],
        "bangla": [
            "আম্বরখানা",
            "সুবিদবাজার",
            "জিন্দাবাজার",
            "টিলাগড়",
            "মদিনা মার্কেট",
            "কুমারপাড়া",
            "শিবগঞ্জ",
            "উপশহর",
            "বটেশ্বর",
            "চৌহাট্টা",
        ],
    },
    "exam": {
        "latin": [
            "mid",
            "final",
            "midterm",
            "semester final",
            "class test",
            "quiz",
            "improvement",
        ],
        "bangla": [
            "মিড",
            "ফাইনাল",
            "মিডটার্ম",
            "সেমিস্টার ফাইনাল",
            "ক্লাস টেস্ট",
            "কুইজ",
            "ইমপ্রুভমেন্ট",
        ],
    },
    "room": {
        "latin": [
            "room 301",
            "room 204",
            "room 502",
            "lab 3",
            "301 number room",
            "305",
        ],
        "bangla": ["রুম ৩০১", "৫০২ নম্বর রুম", "ল্যাব ৩", "রুম 204", "৩০৫"],
    },
    "day": {
        "latin": [
            "sunday",
            "monday",
            "robibar",
            "shombar",
            "mongolbar",
            "budhbar",
            "thursday",
        ],
        "bangla": ["রবিবার", "সোমবার", "মঙ্গলবার", "বুধবার", "বৃহস্পতিবার"],
    },
    "month": {
        "latin": ["january", "march", "april", "june", "august", "october", "december"],
        "bangla": [
            "জানুয়ারি",
            "মার্চ",
            "এপ্রিল",
            "জুন",
            "আগস্ট",
            "অক্টোবর",
            "ডিসেম্বর",
        ],
    },
    "gpa": {
        "latin": ["3.50", "4.00", "4.50", "5.00", "3", "4", "2.75"],
        "bangla": ["৩.৫০", "৪.০০", "৪.৫০", "৫.০০", "3.50", "4.00"],
    },
    "id": {
        "latin": ["221-115-058", "231-134-012", "241-115-007", "212-115-101"],
        "bangla": ["221-115-058", "231-134-012", "২৪১-১১৫-০০৭"],
    },
    "num": {
        "latin": ["2", "5", "7", "12", "25", "100"],
        "bangla": ["২", "৫", "৭", "১২", "২৫", "১০০"],
    },
}

# People spell Banglish freely, so a word has many forms. Train rows pick up these
# forms here, and character n-grams then cover the ones this list misses.
BANGLISH_SPELLINGS = {
    "kokhon": ["kkhon", "khn", "kokhn", "kokon", "kakhon"],
    "kothay": ["kothai", "kothae", "kthay", "koi"],
    "koto": ["kto", "koto"],
    "kobe": ["kbe", "kobey"],
    "ache": ["ase", "achhe", "acche", "ace"],
    "ase": ["ache", "asey", "ace"],
    "ki": ["kii", "ky"],
    "amar": ["amr", "aamar"],
    "ajke": ["ajk", "aajke"],
    "aj": ["aaj"],
    "class": ["cls", "clas", "klass"],
    "routine": ["rutin", "routin", "ruteen"],
    "porer": ["prer", "porar"],
    "theke": ["thke", "theika", "thika"],
    "dao": ["daw", "dau", "den"],
    "koro": ["kro"],
    "korbo": ["krbo", "korbu"],
    "kibhabe": ["kivabe", "kibabe", "kemne", "kivave"],
    "pabo": ["pbo", "pamu"],
    "bus": ["bas"],
    "exam": ["exm", "xm"],
    "lagbe": ["lgbe", "lagbo"],
    "jabe": ["jbe"],
    "hobe": ["hbe", "hoibo"],
    "shuru": ["suru", "shoru"],
    "shesh": ["sesh", "ses"],
    "notice": ["notis", "notic"],
    "bhai": ["vai", "bhaiya"],
    "valo": ["bhalo", "balo"],
    "university": ["varsity", "uni", "versity"],
    "dorkar": ["drkr", "dorker"],
    "ekhon": ["akhon", "ekhn", "ehon"],
    "naki": ["nki", "nakii"],
    "koytay": ["koitay", "kotay", "koyt"],
    "kon": ["kun", "kn"],
    "er": ["r", "ar"],
    # Seen in a real question from Sylhet, where "khola" (open) is said "khula"
    "khola": ["khula"],
    "bondho": ["bondo", "bndho"],
    "kalke": ["kalk", "kaalke"],
}
BANGLA_SPELLINGS = {
    "কী": ["কি"],
    "কীভাবে": ["কিভাবে", "কেমনে"],
    "ক্লাস": ["class"],
    "রুটিন": ["routine"],
    "রুম": ["room"],
    "পরীক্ষা": ["exam", "পরিক্ষা"],
    "পরীক্ষার": ["exam এর", "পরিক্ষার"],
    "বাস": ["bus"],
    "নোটিশ": ["notice", "নোটিস"],
    "ফি": ["fee"],
    "লাইব্রেরি": ["library", "লাইব্রেরী"],
    "স্যার": ["sir"],
    "ভর্তি": ["admission", "ভর্তির"],
    "সার্টিফিকেট": ["certificate"],
    "ট্রান্সক্রিপ্ট": ["transcript"],
    "নাম্বার": ["নম্বর", "number"],
    "সেমিস্টার": ["semester"],
    "ডিপার্টমেন্ট": ["department"],
}
ENDINGS = {
    "banglish": [
        "",
        "",
        "",
        " ?",
        "?",
        " vai",
        " bhai",
        " plz",
        " please",
        " ektu bolo",
    ],
    "bangla": ["", "", "", "?", " ?", " ভাই", " প্লিজ", " একটু বলো"],
    "english": ["", "", "", "?", " ?", " please", " plz", " thanks"],
}


def parse(path=TEMPLATES):
    """Each line becomes one template, with a stable id to split on."""
    templates, topic, counts = [], None, {}
    for number, line in enumerate(path.read_text("utf-8").splitlines(), 1):
        line = line.strip()
        if not line or line.startswith("#"):
            continue
        if line.startswith("== "):
            topic = line[3:]
            if topic not in TOPICS:
                raise ValueError(f"line {number}: unknown topic {topic}")
            continue
        style, _, pattern = line.partition(": ")
        if topic is None or style not in STYLES or not pattern:
            raise ValueError(f"line {number}: expected 'style: pattern'")
        counts[topic, style] = counts.get((topic, style), 0) + 1
        templates.append(
            {
                "id": f"{topic}/{style}/{counts[topic, style]}",
                "topic": topic,
                "style": style,
                "pattern": pattern,
            }
        )
    missing = {(t, s) for t in TOPICS for s in STYLES} - set(counts)
    if missing:
        raise ValueError(f"no templates for {sorted(missing)}")
    return templates


def expand(pattern, style, rng):
    """Fill one random sentence from a pattern."""
    script = "bangla" if style == "bangla" else "latin"
    text = re.sub(r"\[([^\]]*)\]", lambda m: rng.choice(m[1].split("|")), pattern)
    text = re.sub(r"\{(\w+)\}", lambda m: rng.choice(SLOTS[m[1]][script]), text)
    return " ".join(text.split())


def render(templates, rng):
    """Render every template, keeping each normalized text once.

    Dropping a repeat here is what stops one sentence reaching both sides of the
    split through two templates. The same text under two topics is a labelling
    mistake, so it stops the run.
    """
    seen, rows = {}, []
    for template in templates:
        for _ in range(PER_TEMPLATE):
            text = expand(template["pattern"], template["style"], rng)
            key = normalize(text)
            if key in seen:
                if seen[key] != template["topic"]:
                    raise ValueError(
                        f"{text!r} is labelled {seen[key]} and {template['topic']}"
                    )
                continue
            seen[key] = template["topic"]
            rows.append(
                {
                    "text": text,
                    "topic": template["topic"],
                    "style": template["style"],
                    "template": template["id"],
                }
            )
    return rows


def split(rows, rng):
    """Hold out whole templates, chosen separately for each topic and style."""
    groups = {}
    for row in rows:
        ids = groups.setdefault((row["topic"], row["style"]), set())
        ids.add(row["template"])

    held_out = set()
    for ids in groups.values():
        ordered = sorted(ids)
        rng.shuffle(ordered)
        held_out.update(ordered[: max(1, round(len(ordered) * VALIDATION_SHARE))])

    return (
        [row for row in rows if row["template"] not in held_out],
        [row for row in rows if row["template"] in held_out],
    )


def typo(text, rng):
    """One slip of the finger, in a word long enough to survive it."""
    words = text.split()
    long_words = [i for i, word in enumerate(words) if len(word) > 3]
    if not long_words:
        return text
    i = rng.choice(long_words)
    word, at = words[i], rng.randrange(1, len(words[i]) - 1)
    words[i] = rng.choice(
        [
            word[:at] + word[at + 1 :],
            word[:at] + word[at + 1] + word[at] + word[at + 2 :],
            word[:at] + word[at] + word[at:],
        ]
    )
    return " ".join(words)


def vary(row, rng):
    """Another way the same person might type the same question."""
    style = row["style"]
    table = {"banglish": BANGLISH_SPELLINGS, "bangla": BANGLA_SPELLINGS}.get(style, {})
    words = [
        rng.choice(table[word]) if word in table and rng.random() < 0.5 else word
        for word in row["text"].split()
    ]
    text = " ".join(words)
    if style != "bangla" and rng.random() < 0.25:
        text = typo(text, rng)
    return text + rng.choice(ENDINGS[style])


def augment(rows, taken, rng):
    """One variation per row, never one that matches a row already in the dataset."""
    extra = []
    for row in rows:
        text = vary(row, rng)
        key = normalize(text)
        if key not in taken:
            taken.add(key)
            extra.append({**row, "text": text})
    return extra


def build(templates, seed=SEED):
    """Three kinds of row: train, validation, and final.

    Final rows are variations of validation rows. Validation stays unaugmented for
    choosing settings, and these only join when the shipped model is fitted on all data.
    """
    rng = random.Random(seed)
    train, validation = split(render(templates, rng), rng)
    taken = {normalize(row["text"]) for row in train + validation}
    train_extra = augment(train, taken, rng)
    final_extra = augment(validation, taken, rng)
    return (
        [{**row, "split": "train", "augmented": False} for row in train]
        + [{**row, "split": "train", "augmented": True} for row in train_extra]
        + [{**row, "split": "validation", "augmented": False} for row in validation]
        + [{**row, "split": "final", "augmented": True} for row in final_extra]
    )


def main():
    rows = build(parse())
    DATASET.parent.mkdir(exist_ok=True)
    with DATASET.open("w", encoding="utf-8") as out:
        for row in rows:
            out.write(json.dumps(row, ensure_ascii=False) + "\n")
    print(f"{len(rows)} rows: {Counter(row['split'] for row in rows)}")


if __name__ == "__main__":
    main()
