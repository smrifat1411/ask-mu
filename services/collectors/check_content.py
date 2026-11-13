"""Check the approved-content files before they reach anyone.

    uv run check_content.py                 every file in content/
    uv run check_content.py --raw DIR       also check each fact against the saved pages

A wrong fee or date is the worst mistake this product can make, so a figure, email or
link must match its source page, and the Bangla text must carry exactly the same ones.
"""

import argparse
import html
import json
import re
import sys
from collections import Counter
from pathlib import Path

CONTENT = Path(__file__).parent / "content"
# The workspace copy of the site, three folders up. A container has no such folder, and
# pages.py imports this file there, so the path is joined rather than indexed.
DEFAULT_RAW = Path(__file__).parent / ".." / ".." / ".." / "data" / "raw" / "mu-website"

KINDS = {"admission", "service", "directory"}
TOPICS = {
    "programmes",
    "eligibility",
    "fees",
    "scholarship",
    "admission_steps",
    "admission_deadline",
    "academic_calendar",
    "bus_route",
    "certificate",
    "transcript",
    "one_stop",
    "library",
    "career",
    "about_university",
    "clubs",
    "find_teacher",
    "find_office",
    None,  # shown on a page and found by search, but no question topic leads to it
}
REQUIRED = ("key", "kind", "title_en", "title_bn", "body_en", "body_bn", "source_url")
OPTIONAL = ("topic", "office", "contact", "tags")
MAX_BODY = 1500

BANGLA = re.compile("[ঀ-৿]")
BANGLA_DIGITS = str.maketrans("০১২৩৪৫৬৭৮৯", "0123456789")
EMAIL = re.compile(r"[\w.+-]+@[\w-]+(?:\.[\w-]+)+")
LINK = re.compile(r"https?://[^\s)\]>]+")
KEY = re.compile(r"[a-z0-9]+(?:-[a-z0-9]+)*")


def numbers(text):
    """Every figure in a text, in Bangla or Latin digits, with thousands commas removed."""
    plain = re.sub(r"(?<=\d),(?=\d)", "", text.translate(BANGLA_DIGITS))
    return Counter(re.findall(r"\d+(?:\.\d+)?", plain))


def exact_strings(text):
    return Counter(EMAIL.findall(text) + LINK.findall(text))


def page_text(page):
    without_code = re.sub(r"(?is)<(script|style)\b.*?</\1>", " ", page)
    return html.unescape(re.sub(r"<[^>]+>", " ", without_code))


def check_row(row):
    problems = [f"missing {name}" for name in REQUIRED if not row.get(name)]
    if problems:
        return problems
    unknown = set(row) - set(REQUIRED) - set(OPTIONAL)
    if unknown:
        problems.append(f"unknown fields {sorted(unknown)}")
    if not KEY.fullmatch(row["key"]):
        problems.append("key must be lower-case words joined by hyphens")
    if row["kind"] not in KINDS:
        problems.append(f"unknown kind {row['kind']}")
    if row.get("topic") not in TOPICS:
        problems.append(f"unknown topic {row.get('topic')}")
    for name in ("title_en", "body_en"):
        if BANGLA.search(row[name]):
            problems.append(f"{name} holds Bangla text")
    for name in ("title_bn", "body_bn"):
        if not BANGLA.search(row[name]):
            problems.append(f"{name} holds no Bangla text")
    for name in ("body_en", "body_bn"):
        if len(row[name]) > MAX_BODY:
            problems.append(f"{name} is over {MAX_BODY} characters")
    if numbers(row["body_en"]) != numbers(row["body_bn"]):
        difference = numbers(row["body_en"]) - numbers(row["body_bn"])
        difference += numbers(row["body_bn"]) - numbers(row["body_en"])
        problems.append(f"figures differ between languages: {dict(difference)}")
    if exact_strings(row["body_en"]) != exact_strings(row["body_bn"]):
        problems.append("emails or links differ between languages")
    return problems


def check_source(row, pages):
    """A fact not on the page it cites is not a fact we can stand behind."""
    page = pages.get(row["source_url"])
    if page is None:
        return [f"no saved page for {row['source_url']}"]
    text = page_text(page)
    missing = [n for n in numbers(row["body_en"]) if n not in numbers(text)]
    problems = [f"figure {n} is not on the source page" for n in missing]
    for value in exact_strings(row["body_en"]):
        if value not in page:
            problems.append(f"{value} is not on the source page")
    return problems


def load_pages(raw):
    """Every saved page, by URL. A later fetch of the same URL replaces an earlier one."""
    pages = {}
    for line in (raw / "index.jsonl").read_text("utf-8").splitlines():
        entry = json.loads(line)
        if entry["status"] == 200:
            pages[entry["url"]] = (raw / "pages" / entry["file"]).read_text(
                "utf-8", errors="replace"
            )
    return pages


def load_rows(folder=CONTENT):
    return [
        (path.name, number, json.loads(line))
        for path in sorted(folder.glob("*.jsonl"))
        for number, line in enumerate(path.read_text("utf-8").splitlines(), 1)
        if line.strip()
    ]


def check_all(rows, pages=None):
    problems = []
    seen = set()
    for name, number, row in rows:
        found = check_row(row)
        if row.get("key") in seen:
            found.append("key is used twice")
        seen.add(row.get("key"))
        if pages is not None and not found:
            found += check_source(row, pages)
        problems += [f"{name}:{number} {row.get('key')}: {p}" for p in found]
    return problems


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--raw", type=Path, nargs="?", const=DEFAULT_RAW)
    args = parser.parse_args()
    rows = load_rows()
    problems = check_all(rows, load_pages(args.raw) if args.raw else None)
    print("\n".join(problems) or f"{len(rows)} rows are clean")
    sys.exit(1 if problems else 0)


if __name__ == "__main__":
    main()
