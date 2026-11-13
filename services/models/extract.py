"""Read a PDF or a web page into parts an admin can review (Batch 19b).

Each part is a heading and the text under it, cut to the size of a hand-written row, in
the language it is written in. Nothing is stored and no text is logged.

Two kinds of input are caught rather than read, because a part that reads as nonsense
would still be searchable: Bangla typed in an old Bijoy font comes out as Latin symbols
("wkÿv_©x" for "শিক্ষার্থী"), and a scan has no text at all.
"""

import io
import re
from collections import Counter
from html.parser import HTMLParser

from pdfminer.high_level import extract_pages
from pdfminer.layout import LTChar, LTTextContainer, LTTextLine

MAX_PART = 1500  # the size of a hand-written row (check_content.MAX_BODY)
MAX_TITLE = 120
MAX_PARTS = 200  # what the database takes in one go
MAX_PAGES = 100
BANGLA = re.compile("[ঀ-৿]")
# Bijoy fonts draw Bangla from Latin-1 and Windows-1252 symbols. Plain dashes, quotes,
# bullets and the ellipsis are left out: English text is full of them.
BIJOY_SYMBOL = re.compile("[¡-ÿ†‡ˆ‰ŠšŒœŸŽžƒ˜‹›™]")
BIJOY_FONT = re.compile(r"MJ\b|MJ[-,]|bijoy", re.IGNORECASE)
HEADING_RATIO = 1.15


def language(text: str) -> str:
    # Letters only: Bangla vowel signs are not letters, and would tip a mixed line
    letters = [ch for ch in text if ch.isalpha()]
    bangla = sum(1 for ch in letters if BANGLA.match(ch))
    return "bn" if bangla > 0.5 * max(1, len(letters)) else "en"


def is_bijoy(text: str, fonts=()) -> bool:
    """Bangla in an ANSI font: the font says so, or the text is full of its symbols."""
    if len(BANGLA.findall(text)) > 0.01 * max(1, len(text)):
        return False
    shown = re.sub(r"\s", "", text)
    if any(BIJOY_FONT.search(font.split("+")[-1]) for font in fonts) and shown:
        return True
    return len(BIJOY_SYMBOL.findall(shown)) > 0.05 * max(1, len(shown))


def short_title(text: str) -> str:
    line = text.strip().split("\n")[0].strip()
    if len(line) <= 80:
        return line
    return line[:80].rsplit(" ", 1)[0].rstrip(",;:-") + "…"


def chunks(paragraphs: list[str]) -> list[str]:
    """Paragraphs packed into pieces of at most MAX_PART characters, split at sentences
    (then words) only when one paragraph alone is too long."""
    pieces = []
    for paragraph in paragraphs:
        while len(paragraph) > MAX_PART:
            cut = max(
                paragraph.rfind(mark, 0, MAX_PART) for mark in (". ", "। ", "? ", "! ")
            )
            if cut < MAX_PART // 2:
                cut = paragraph.rfind(" ", 0, MAX_PART)
            if cut <= 0:
                cut = MAX_PART - 1
            pieces.append(paragraph[: cut + 1].strip())
            paragraph = paragraph[cut + 1 :].strip()
        pieces.append(paragraph)
    packed = []
    for piece in filter(None, pieces):
        if packed and len(packed[-1]) + 1 + len(piece) <= MAX_PART:
            packed[-1] += "\n" + piece
        else:
            packed.append(piece)
    return packed


def to_parts(blocks, fallback_title=""):
    """blocks: ("h" or "p", text, page). A heading starts a part; the text under it is the
    body. Text before any heading takes the fallback title, else its own first line."""
    sections = []
    current = None
    for kind, text, page in blocks:
        if kind == "h":
            # Two headings in a row: the later, closer one names the text
            if current and not current["paragraphs"]:
                current.update(title=text, page=page)
            else:
                current = {"title": text, "page": page, "paragraphs": []}
                sections.append(current)
            continue
        if current is None:
            current = {
                "title": fallback_title or short_title(text),
                "page": page,
                "paragraphs": [],
            }
            sections.append(current)
        current["paragraphs"].append(text)

    parts = []
    for section in sections:
        title = section["title"].strip().rstrip(":").strip()[:MAX_TITLE]
        for number, body in enumerate(chunks(section["paragraphs"]), 1):
            name = title if number == 1 else f"{title} ({number})"
            parts.append(
                {
                    "title": name,
                    "body": body,
                    "page": section["page"],
                    "lang": language(f"{name}\n{body}"),
                }
            )
    return {"parts": parts[:MAX_PARTS], "cut": len(parts) > MAX_PARTS}


def read_pdf(data: bytes) -> dict:
    lines = []  # (page, text, size, bold), or None between text boxes
    fonts = set()
    pages = 0
    try:
        # ponytail: pdfminer is pure Python and shares this process with chat; uploads are
        # admin-only and rare. Move it to a worker process if an upload ever slows chat.
        for pages, layout in enumerate(
            extract_pages(io.BytesIO(data), maxpages=MAX_PAGES), 1
        ):
            for box in layout:
                if not isinstance(box, LTTextContainer):
                    continue
                # A lone line can sit on the page without a box around it
                for line in [box] if isinstance(box, LTTextLine) else box:
                    chars = [
                        ch
                        for ch in line
                        if isinstance(ch, LTChar) and ch.get_text().strip()
                    ]
                    text = re.sub(r"\s+", " ", line.get_text()).strip()
                    if not chars or not text:
                        continue
                    fonts.update(ch.fontname for ch in chars)
                    size = round(
                        Counter(round(ch.size, 1) for ch in chars).most_common(1)[0][0],
                        1,
                    )
                    bold = all("bold" in ch.fontname.lower() for ch in chars)
                    lines.append((pages, text, size, bold))
                lines.append(None)
    # A damaged, encrypted or hostile file can fail anywhere inside the parser
    except Exception:
        return {"pages": pages, "parts": [], "cut": False, "caught": "unreadable"}

    texts = [line[1] for line in lines if line]
    everything = "\n".join(texts)
    if pages and len(re.sub(r"\s", "", everything)) < 20 * pages:
        return {"pages": pages, "parts": [], "cut": False, "caught": "scan"}
    if is_bijoy(everything, fonts):
        return {"pages": pages, "parts": [], "cut": False, "caught": "bijoy"}

    sizes = Counter()
    for line in filter(None, lines):
        sizes[line[2]] += len(line[1])
    body_size = sizes.most_common(1)[0][0]

    def heading(line):
        _, text, size, bold = line
        sentence = text.endswith((".", "।", ",", ";")) and not text[-2:-1].isdigit()
        return (
            len(text) <= MAX_TITLE
            and not sentence
            and (size >= body_size * HEADING_RATIO or (bold and size >= body_size))
        )

    blocks = []
    paragraph = []

    def flush():
        if paragraph:
            blocks.append(("p", " ".join(t for _, t in paragraph), paragraph[0][0]))
            paragraph.clear()

    for line in lines:
        if line is None:
            flush()
        elif heading(line):
            flush()
            blocks.append(("h", line[1], line[0]))
        else:
            paragraph.append((line[0], line[1]))
    flush()

    return {"pages": pages, **to_parts(blocks), "caught": None}


SKIP = {
    "script",
    "style",
    "noscript",
    "nav",
    "header",
    "footer",
    "form",
    "svg",
    "button",
    "select",
    "template",
}
BREAKS = {
    "p",
    "div",
    "li",
    "tr",
    "td",
    "th",
    "dd",
    "dt",
    "section",
    "article",
    "blockquote",
    "pre",
    "ul",
    "ol",
    "table",
}
VOID = {"br", "img", "hr", "input", "meta", "link", "wbr", "source", "area", "col"}
HEADINGS = {"h1", "h2", "h3", "h4", "h5", "h6"}


class Blocks(HTMLParser):
    """Headings and paragraphs of a page, skipping menus and scripts. With only_class set,
    only the text inside the first element of that class (a Telegram post)."""

    def __init__(self, only_class=None):
        super().__init__(convert_charrefs=True)
        self.only_class = only_class
        # -1: not inside the element yet; then how deep inside it; None: past it
        self.depth = 0 if only_class is None else -1
        self.skip = 0
        self.blocks = []
        self.text = []
        self.heading = False

    def flush(self):
        text = re.sub(r"[ \t\r\f\v]+", " ", "".join(self.text))
        text = "\n".join(line.strip() for line in text.split("\n")).strip()
        if text:
            self.blocks.append(
                ("h" if self.heading else "p", re.sub(r"\n{2,}", "\n", text), None)
            )
        self.text = []

    def handle_starttag(self, tag, attrs):
        if self.depth is None:
            return
        if self.depth == -1:
            classes = (dict(attrs).get("class") or "").split()
            if self.only_class in classes:
                self.depth = 1
            return
        if tag in SKIP:
            self.skip += 1
        if self.only_class and tag not in VOID:
            self.depth += 1
        if tag in HEADINGS or tag in BREAKS:
            self.flush()
            self.heading = tag in HEADINGS
        if tag == "br":
            self.text.append("\n")

    def handle_endtag(self, tag):
        if self.depth is None or self.depth == -1 or tag in VOID:
            return
        if tag in SKIP and self.skip:
            self.skip -= 1
        if tag in HEADINGS or tag in BREAKS:
            self.flush()
            self.heading = False
        if self.only_class:
            self.depth -= 1
            if self.depth == 0:
                self.flush()
                self.depth = None  # the first post only

    def handle_data(self, data):
        if self.depth is not None and self.depth >= 0 and not self.skip:
            self.text.append(data)


def read_html(html: str, telegram=False) -> dict:
    if telegram:
        parser = Blocks(only_class="tgme_widget_message_text")
        parser.feed(html)
        parser.close()
        # A post is one part: its first line names it, and the whole post is the body
        text = "\n".join(text for _, text, _ in parser.blocks)
        blocks = [("p", text, None)] if text else []
    else:
        # The university's pages have two <main>s, and the last is the content column
        start = html.rfind("<main")
        end = html.find("</main>", start)
        parser = Blocks()
        parser.feed(html[start:end] if start != -1 and end != -1 else html)
        parser.close()
        blocks = parser.blocks
    if not blocks:
        return {"pages": 0, "parts": [], "cut": False, "caught": "empty"}
    if is_bijoy("\n".join(text for _, text, _ in blocks)):
        return {"pages": 0, "parts": [], "cut": False, "caught": "bijoy"}
    title = "" if telegram else page_title(html)
    return {"pages": 0, **to_parts(blocks, title), "caught": None}



def page_title(html: str) -> str:
    """The page's <title>, for text above its first heading."""
    found = re.search(r"<title[^>]*>(.*?)</title>", html, re.IGNORECASE | re.DOTALL)
    return re.sub(r"\s+", " ", found.group(1)).strip() if found else ""
