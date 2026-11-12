"""The knowledge pages, which questions they answer, and how search is scored.

No training code here, so the service and the tests need no PyTorch.
"""

import json
from pathlib import Path

import numpy as np
from sklearn.feature_extraction.text import TfidfVectorizer

from text import STYLES, normalize

PAGES = Path(__file__).parent / "knowledge_pages.jsonl"
TOP = 3  # AI-KNW-01

FACULTY = [
    "faculty-members/department-of-business-administration",
    "faculty-members/department-of-computer-science-engineering",
    "faculty-members/department-of-data-science",
    "faculty-members/department-of-economics",
    "faculty-members/department-of-electrical-electronic-engineering",
    "faculty-members/department-of-english",
    "faculty-members/department-of-law-justice",
    "faculty-members/department-of-software-engineering",
]
OFFICES = [
    "office-administration/admission",
    "office-administration/it",
    "office-administration/office-of-the-board-of-trustees",
    "office-administration/office-of-the-controller-of-examinations",
    "office-administration/office-of-the-pro-vice-chancellor",
    "office-administration/office-of-the-registrar",
    "office-administration/office-of-the-student-welfare",
    "office-administration/office-of-the-treasurer",
    "office-administration/office-of-the-vice-chancellor",
    "office-administration/university-engineers-electrical-civil",
    "university/contact",
]
ADMISSION = ["admission/undergraduate", "admission/graduate"]
CERTIFICATES = [
    "policies-regulations/apply-for-certificate-and-transcript",
    "facilities/one-stop-service",
]
# Which pages answer which topic. Routine and bus topics come from database lookups.
RELEVANT = {
    "programmes": [
        "programmes/honours-programmes",
        "programmes/masters-programmes",
        "programmes/short-programmes",
    ],
    "eligibility": ADMISSION,
    "fees": [
        "admission/programme-fee-structure",
        "policies-regulations/payment-instruction",
    ],
    "scholarship": ["admission/scholarship-aid"],
    "admission_steps": ADMISSION
    + ["admission/online-admission-form", "office-administration/admission"],
    "admission_deadline": ADMISSION + ["office-administration/admission"],
    "certificate": CERTIFICATES,
    "transcript": CERTIFICATES,
    "one_stop": ["facilities/one-stop-service"],
    "library": ["facilities/library-faculity", "office-administration/library"],
    "career": ["facilities/career-centre"],
    "find_teacher": FACULTY,
    "find_office": OFFICES,
    "academic_calendar": ["policies-regulations/academic-calendar-autumn-term-2026"],
    "about_university": [
        page["slug"]
        for page in map(json.loads, PAGES.read_text("utf-8").splitlines())
        if page["slug"].split("/")[0]
        in ("university", "iqac", "research", "leadership-and-management", "leadership-2")
        and page["slug"] != "university/contact"
    ]
    + [
        "school-of-science-technology/school-of-science-technology",
        "school-of-business-economics/school-of-business-economics",
    ],
    "clubs": [
        page["slug"]
        for page in map(json.loads, PAGES.read_text("utf-8").splitlines())
        if page["slug"].startswith("club-organisations/")
    ],
}
# Trained without these, to see if the model handles content it has never been shown.
# Batch 7 adds and edits pages, so a model that only memorised today's pages is useless.
UNSEEN_TOPICS = ("library", "career", "scholarship")


def load_pages():
    pages = [json.loads(line) for line in PAGES.read_text("utf-8").splitlines()]
    for page in pages:
        page["passage"] = f"{page['title']}\n{page['text']}"
    return pages


def hits(rows, ranked, pages):
    """For each question, is a page that answers it among the first three?"""
    return [
        any(pages[i]["slug"] in RELEVANT[row["topic"]] for i in order[:TOP])
        for row, order in zip(rows, ranked)
    ]


def report(rows, ranked, pages):
    found = hits(rows, ranked, pages)
    scores = {"overall": float(np.mean(found)), "n": len(rows)}
    for style in STYLES:
        chosen = [hit for hit, row in zip(found, rows) if row["style"] == style]
        scores[style] = float(np.mean(chosen)) if chosen else None
    return scores


def rank(question_vectors, page_vectors):
    return (-(question_vectors @ page_vectors.T)).argsort(axis=1)


def tfidf_ranks(rows, pages):
    vectorizer = TfidfVectorizer(
        analyzer="char_wb",
        ngram_range=(2, 5),
        sublinear_tf=True,
        preprocessor=normalize,
    )
    page_vectors = vectorizer.fit_transform(page["passage"] for page in pages)
    question_vectors = vectorizer.transform(row["text"] for row in rows)
    return (-(question_vectors @ page_vectors.T).toarray()).argsort(axis=1)
