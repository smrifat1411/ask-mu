"""The lines of a reviewed answer that answer the question (Batch 19d).

A row is quoted, never rewritten: this only chooses which of its lines to show first, and
the whole text stays one tap away, so no figure can change. Measured in measure_lines.py.

A line is read with the line its list hangs from, because "• Friday: 4:00 p.m. to 8:00
p.m." says nothing about the library on its own. A word counts when the question shares
it with a line and it is rare in the row: a word in most lines ("library", "fee") names
the row, not a line. The English and Bangla texts of a row, and the reply's Banglish, are
read together when they have the same lines, so "urgent hole?" finds "Urgent delivery"
under a Banglish reply.
"""

import math
import re

from text import normalize

# \w misses the Bangla vowel signs, so the Bangla block is named
WORD = re.compile(r"[\wঀ-৿]+")

# Asking words in the three styles. They carry no detail, and a follow-on must not ride on
# them: "What is the hostel fee?" after the transcript answer shares "the" and "fee".
ASKING = set(
    """
    what whats which when where who why how is are was were the and for with from about
    does can could will would there this that any much many please tell me you your one
    ki koto kotto kobe kokhon kothay kivabe kemne kno keno ke kara hole hoy hobe ache
    ase nai lage lagbe dao den bolo bolen jante chai amar ami tumi apni er te e o ar
    কী কি কত কবে কখন কোথায় কীভাবে কিভাবে কেন কে হলে হয় হবে আছে নেই লাগে লাগবে দিন
    বলুন বলো জানতে চাই আমার আমি আর ও এর তে
    """.split()
)

# The number of lines shown before "Full answer"
MOST_SHOWN = 4

# A word in more than this share of a row's lines names the row, not a line
RARE = 0.5


def lines_of(body):
    """The non-empty lines, each bullet with the position of the line its list hangs from.

    Same rule as the chat's card (apps/web .../chat/_lib/lines.ts): a blank line ends a
    list, and a bullet starts with "•".
    """
    out, head = [], None
    for raw in body.split("\n"):
        text = raw.strip()
        if not text:
            head = None
            continue
        bullet = text.startswith("•")
        out.append((text, head if bullet else None))
        if not bullet:
            head = len(out) - 1
    return out


# Department names as people write them in Bangla, against the Latin the rows use
DEPARTMENTS = {
    "সিএসই": "cse",
    "ইইই": "eee",
    "বিবিএ": "bba",
    "এমবিএ": "mba",
    "এলএলবি": "llb",
    "এলএলএম": "llm",
}


def _word(word):
    """One spelling per word: Bangla department names in Latin, English plurals singular."""
    word = DEPARTMENTS.get(word, word)
    if (
        word.isascii()
        and len(word) > 4
        and word.endswith("s")
        and not word.endswith("ss")
    ):
        return word[:-1]
    return word


def words(text):
    found = (_word(w) for w in WORD.findall(normalize(text)))
    return {
        w
        for w in found
        if w not in ASKING and (len(w) > 2 or not w.isascii() or w.isdigit())
    }


def views(texts):
    """The texts that line up with the first one, line for line."""
    first = len(lines_of(texts[0]))
    return [text for text in texts if text and len(lines_of(text)) == first]


def _read(texts):
    """Each line's words in every style that lines up, with its heading's words."""
    read = None
    for text in views(texts):
        lines = lines_of(text)
        here = [
            words(line + ("" if head is None else " " + lines[head][0]))
            for line, head in lines
        ]
        read = here if read is None else [a | b for a, b in zip(read, here)]
    return read


def shared(question, texts):
    """Per line: the question's words it holds that are rare in the answer, by weight."""
    read = _read(texts)
    count = len(read)
    weight = {}
    for word in words(question):
        holding = sum(word in line for line in read)
        if holding and holding <= max(1, RARE * count):
            weight[word] = math.log(1 + count / holding)
    return [sum(weight.get(word, 0) for word in line) for line in read]


def _standing_out(question, texts):
    """Positions of the lines holding the question's rare words, within 80% of the best."""
    scores = shared(question, texts)
    top = max(scores, default=0)
    return [k for k, score in enumerate(scores) if top and score >= 0.8 * top]


def pick(question, texts):
    """Positions of the lines to show first, in reading order; empty for the whole answer.

    `texts[0]` is the text shown, the others the same answer in other styles. An answer of
    MOST_SHOWN lines or fewer shows whole. More lines standing out than MOST_SHOWN means
    the question is about the whole answer ("What are the undergraduate tuition fees?").
    """
    if len(lines_of(texts[0])) <= MOST_SHOWN:
        return []
    picked = _standing_out(question, texts)
    return picked if len(picked) <= MOST_SHOWN else []


def follows_on(question, texts):
    """Whether a message that found nothing alone is about this answer ("urgent hole?").

    Every word of the message that is not an asking word must be in the answer, and one of
    them rare in it, so "What is the hostel fee?" never takes the transcript answer.
    """
    asked = words(question)
    held = set().union(*_read(texts))
    return bool(asked) and asked <= held and bool(_standing_out(question, texts))
