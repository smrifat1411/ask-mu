"""What training and serving must agree on, kept in one place.

A model only knows the text it was trained on. If serving cleaned text even slightly
differently, the scores from training would stop being true, so both import this.
"""

import re
import unicodedata

MAX_TEXT = 500  # FR-CHT-09
MAX_TOKENS = 128  # about 400 Bangla characters, so the end of a very long message is cut
NOTICE_TEXT_LIMIT = 1500  # the title and the opening say what a notice is about

STYLES = ("banglish", "bangla", "english")
TOPICS = (
    "routine_today",
    "next_class",
    "class_room",
    "teacher_schedule",
    "free_room",
    "exam_date",
    "exam_seat",
    "academic_calendar",
    "next_bus",
    "live_bus",
    "bus_route",
    "latest_notice",
    "notice_search",
    "programmes",
    "eligibility",
    "fees",
    "scholarship",
    "admission_steps",
    "admission_deadline",
    "certificate",
    "transcript",
    "one_stop",
    "library",
    "career",
    "about_university",
    "clubs",
    "find_teacher",
    "find_office",
    "greeting",
    "thanks",
    "bot_identity",
    "out_of_scope",
)
OUT_OF_SCOPE = "out_of_scope"

BANGLA_SCRIPT = re.compile("[ঀ-৿]")


def normalize(text):
    """Bangla letters have two valid encodings, so NFC first, or one word looks like two."""
    return " ".join(unicodedata.normalize("NFC", text).lower().split())


def is_bangla(text):
    """Any Bangla letter counts: someone who typed one can read a reply in Bangla."""
    return BANGLA_SCRIPT.search(text) is not None


def notice_text(title, body):
    """What a notice model reads, the same for training and serving."""
    return f"{title}\n{body or ''}"[:NOTICE_TEXT_LIMIT]


def query_text(text):
    """The embedding model was trained with these two prefixes, so they stay."""
    return f"query: {normalize(text)}"


def passage_text(text):
    return f"passage: {normalize(text)}"
