"""How two notices are compared, the same for training and serving."""

import re

from text import normalize

PIECE = 5
BANGLA_DIGITS = str.maketrans("০১২৩৪৫৬৭৮৯", "0123456789")
# Only the shortcodes old pages hold. A bracket can also carry meaning, as in "[CSE] Routine"
SHORTCODE = re.compile(r"\[/?(?:gview|button|ultimatetables)\b[^\]]*\]?")
NUMBER = re.compile(r"\d+")
# Who a notice is for, read from its opening. Same-day routines of two departments read
# almost alike, so no similarity score can be trusted to keep them apart.
OPENING = 160
AUDIENCE_WORDS = {
    key: re.compile(pattern)
    for key, pattern in {
        "cse": r"\bcse\b|computer science|সিএসই",
        "eee": r"\beee\b|electrical|ইইই",
        "swe": r"\bswe\b|software engineering|dept\. of se\b|সফটওয়্যার",
        "ds": r"data science|ডেটা সায়েন্স|ডাটা সায়েন্স",
        "bba": r"\bbba\b|বিবিএ",
        "mba": r"\bmba\b|এমবিএ",
        "eco": r"economics|অর্থনীতি",
        "english": r"\benglish\b|ইংরেজি",
        "law": r"\blaw\b|আইন",
        "llb": r"\bll\.?\s?b\b",
        "llm": r"\bll\.?\s?m\b",
        "ba": r"\bb\.\s?a\b",
        "ma": r"\bm\.\s?a\b",
        "day": r"\(day\)|দিবা",
        "evening": r"\(eve(?:ning)?\)|\beve\b|সান্ধ্য",
    }.items()
}


def clean(text):
    """Old pages hold a file shortcode that makes unrelated notices look alike."""
    return normalize(SHORTCODE.sub(" ", text).translate(BANGLA_DIGITS))


def numbers(text):
    return set(NUMBER.findall(text))


def pieces(text):
    return {text[i : i + PIECE] for i in range(len(text) - PIECE + 1)}


def containment(a, b):
    """Share of the shorter text found in the longer one.

    Cosine punishes a short post of a long notice, and this does not. Letters, not
    words, because "BBA" against "CSE" must still lower it in a four-word title.
    """
    first, second = sorted((pieces(a), pieces(b)), key=len)
    return len(first & second) / len(first) if first else 0.0


def same_numbers(a, b):
    """Dates decide it: a yearly notice repeats its wording and changes only the numbers."""
    first, second = sorted((numbers(a), numbers(b)), key=len)
    return len(first & second) / len(first) if first else 1.0


def features(vectorizer, a, b):
    a, b = clean(a), clean(b)
    vectors = vectorizer.transform([a, b])
    similarity = (vectors[0] @ vectors[1].T).toarray()[0, 0]
    return [similarity, containment(a, b), same_numbers(a, b)]


def audience_words(text):
    opening = clean(text)[:OPENING]
    return {key for key, pattern in AUDIENCE_WORDS.items() if pattern.search(opening)}


def different_audience(a, b):
    """True when each notice names someone the other does not, so they cannot be one notice.

    A wrong merge hides a notice for good, while a missed merge only shows it twice. A
    short post that names fewer people may still be the same notice, so that stays allowed.
    """
    first, second = audience_words(a), audience_words(b)
    return not (first <= second or second <= first)
