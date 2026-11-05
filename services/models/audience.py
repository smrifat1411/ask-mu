"""Which department and batch a notice is for, from fixed lists (AI spec, section 1).

A wrong audience hides a notice from the students who need it, while no audience shows
it to everyone. So this only answers when the title names exactly one department, and
only for categories that are really addressed to one group: "Appointment of Head of
the Department of EEE" is for everyone.
"""

import re

from text import normalize

AUDIENCE_CATEGORIES = {"class_change", "exam", "result"}
BANGLA_DIGITS = str.maketrans("০১২৩৪৫৬৭৮৯", "0123456789")

DEPARTMENTS = {
    "cse": r"\bcse\b|computer science|সিএসই|কম্পিউটার সায়েন্স",
    "eee": r"\beee\b|electrical|ইইই",
    "swe": r"\bswe\b|software engineering|dept\. of se\b|সফটওয়্যার",
    "ds": r"data science|ডেটা সায়েন্স|ডাটা সায়েন্স",
    "bba": r"\bbba\b|\bmba\b|business administration|বিবিএ|এমবিএ",
    "eco": r"economics|অর্থনীতি",
    # "English Language Camp" is a course for everyone, so plain "english" is not enough
    "eng": r"(?:dept\.?|department) of english|english dep|\bin english\b|^english mid|ইংরেজি বিভাগ",
    "law": r"\bll\.?\s?[bm]\b|\blaw\b|আইন",
}
DEPARTMENTS = {key: re.compile(pattern) for key, pattern in DEPARTMENTS.items()}
# The digit checks keep a year out: "2026 Batch" must not read as batch 026
BATCH = re.compile(
    r"(?<![0-9])([0-9]{1,3})\s*(?:st|nd|rd|th)?\s*batch\b"
    r"|\bbatch\s*([0-9]{1,3})(?![0-9])"
    r"|(?<![0-9])([0-9]{1,3})\s*(?:তম)?\s*ব্যাচ"
)
# "55th and 56th batch" is for two batches, so it names no single one
TWO_BATCHES = re.compile(
    r"[0-9]{1,3}(?:st|nd|rd|th)?\s*(?:and|&|,|ও)\s*[0-9]{1,3}(?:st|nd|rd|th)?\s*(?:তম)?\s*(?:batch|ব্যাচ)"
)


def audience(title, category):
    if category not in AUDIENCE_CATEGORIES:
        return {"department": None, "batch": None}
    text = normalize(title).translate(BANGLA_DIGITS)
    named = [key for key, pattern in DEPARTMENTS.items() if pattern.search(text)]
    batches = {
        next(group for group in found.groups() if group)
        for found in BATCH.finditer(text)
    }
    return {
        "department": named[0] if len(named) == 1 else None,
        "batch": (
            batches.pop() if len(batches) == 1 and not TWO_BATCHES.search(text) else None
        ),
    }
