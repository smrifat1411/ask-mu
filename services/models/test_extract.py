"""Run with: uv run python -m unittest test_extract

The PDFs are built here, byte by byte, so each test shows exactly what the file holds.
"""

import unittest

import extract


def make_pdf(pages):
    """pages: a list of pages, each a list of (font, size, text). Fonts are not embedded,
    so the name is all a reader sees, which is what the Bijoy check looks at."""
    fonts = sorted({font for page in pages for font, _, _ in page})
    objects = []  # bodies; object n is objects[n - 1]

    def add(body):
        objects.append(body)
        return len(objects)

    catalog = add(b"")
    tree = add(b"")
    font_ids = {
        name: add(
            f"<< /Type /Font /Subtype /Type1 /BaseFont /{name} /Encoding /WinAnsiEncoding >>".encode()
        )
        for name in fonts
    }
    resources = " ".join(f"/F{i} {font_ids[name]} 0 R" for i, name in enumerate(fonts))
    kids = []
    for page in pages:
        stream = b"BT\n"
        y = 780
        for font, size, text in page:
            escaped = (
                text.encode("cp1252")
                .replace(b"\\", b"\\\\")
                .replace(b"(", b"\\(")
                .replace(b")", b"\\)")
            )
            stream += (
                f"/F{fonts.index(font)} {size} Tf 1 0 0 1 50 {y} Tm (".encode()
                + escaped
                + b") Tj\n"
            )
            y -= size * 1.4
        stream += b"ET"
        content = add(
            b"<< /Length %d >>\nstream\n" % len(stream) + stream + b"\nendstream"
        )
        kids.append(
            add(
                f"<< /Type /Page /Parent {tree} 0 R /MediaBox [0 0 612 842] "
                f"/Resources << /Font << {resources} >> >> /Contents {content} 0 R >>".encode()
            )
        )
    objects[catalog - 1] = f"<< /Type /Catalog /Pages {tree} 0 R >>".encode()
    objects[tree - 1] = (
        f"<< /Type /Pages /Kids [{' '.join(f'{k} 0 R' for k in kids)}] /Count {len(kids)} >>".encode()
    )

    out = b"%PDF-1.4\n"
    offsets = []
    for number, body in enumerate(objects, 1):
        offsets.append(len(out))
        out += b"%d 0 obj\n" % number + body + b"\nendobj\n"
    xref = len(out)
    out += b"xref\n0 %d\n0000000000 65535 f \n" % (len(objects) + 1)
    out += b"".join(b"%010d 00000 n \n" % offset for offset in offsets)
    out += b"trailer\n<< /Size %d /Root 1 0 R >>\nstartxref\n%d\n%%%%EOF\n" % (
        len(objects) + 1,
        xref,
    )
    return out


BODY = "Helvetica"
BOLD = "Helvetica-Bold"


class PdfTests(unittest.TestCase):
    def test_headings_split_the_text_into_parts_with_their_pages(self):
        pdf = make_pdf(
            [
                [
                    (BOLD, 22, "Hostel guide"),
                    (BOLD, 15, "Applying for a seat"),
                    (
                        BODY,
                        11,
                        "Fill in the hostel form at the Student Affairs office.",
                    ),
                    (BODY, 11, "Seats are given in the order forms arrive."),
                ],
                [
                    (BOLD, 15, "Hostel rules"),
                    (BODY, 11, "Visitors stay in the common room."),
                ],
            ]
        )
        found = extract.read_pdf(pdf)
        self.assertIsNone(found["caught"])
        self.assertEqual(found["pages"], 2)
        # The document title had no text of its own, so the closer heading names the part
        self.assertEqual(
            [p["title"] for p in found["parts"]],
            ["Applying for a seat", "Hostel rules"],
        )
        self.assertIn("Student Affairs office", found["parts"][0]["body"])
        self.assertIn("order forms arrive", found["parts"][0]["body"])
        self.assertEqual([p["page"] for p in found["parts"]], [1, 2])
        self.assertEqual({p["lang"] for p in found["parts"]}, {"en"})

    def test_text_before_any_heading_is_named_by_its_first_line(self):
        found = extract.read_pdf(
            make_pdf([[(BODY, 11, "The library opens at nine on working days.")]])
        )
        self.assertEqual(
            found["parts"][0]["title"], "The library opens at nine on working days."
        )

    def test_bangla_in_a_bijoy_font_is_caught_by_the_font_name(self):
        pdf = make_pdf(
            [[("SutonnyMJ", 12, "Avgv`i wek¦we`¨vj‡qi QvÎ-QvÎx‡`i Rb¨ †bvwUk")] * 3]
        )
        found = extract.read_pdf(pdf)
        self.assertEqual(found["caught"], "bijoy")
        self.assertEqual(found["parts"], [])

    def test_bijoy_symbols_are_caught_even_in_another_font(self):
        found = extract.read_pdf(
            make_pdf([[(BODY, 12, "wkÿv_©x‡`i Rb¨ cÖ‡qvRbxq Z_¨ †`Lyb")] * 3])
        )
        self.assertEqual(found["caught"], "bijoy")

    def test_a_page_with_no_text_is_a_scan(self):
        found = extract.read_pdf(make_pdf([[], []]))
        self.assertEqual(found["caught"], "scan")

    def test_a_file_that_is_not_a_pdf_is_unreadable(self):
        self.assertEqual(extract.read_pdf(b"hello, not a pdf")["caught"], "unreadable")


class SplitTests(unittest.TestCase):
    def test_a_long_section_is_cut_at_sentences_into_numbered_parts(self):
        sentence = "Each student keeps the library card safe and shows it at the desk. "
        found = extract.to_parts([("h", "Library card", 1), ("p", sentence * 40, 1)])
        titles = [p["title"] for p in found["parts"]]
        self.assertEqual(titles[:2], ["Library card", "Library card (2)"])
        self.assertTrue(all(len(p["body"]) <= extract.MAX_PART for p in found["parts"]))
        self.assertTrue(all(p["body"].endswith(".") for p in found["parts"]))

    def test_short_paragraphs_share_a_part(self):
        found = extract.to_parts(
            [("h", "Rules", 1), ("p", "One.", 1), ("p", "Two.", 1)]
        )
        self.assertEqual(found["parts"][0]["body"], "One.\nTwo.")

    def test_a_trailing_colon_leaves_the_title(self):
        found = extract.to_parts([("h", "Fees:", 1), ("p", "Paid each month.", 1)])
        self.assertEqual(found["parts"][0]["title"], "Fees")

    def test_language_follows_the_script(self):
        self.assertEqual(extract.language("লাইব্রেরি সন্ধ্যা পর্যন্ত খোলা"), "bn")
        self.assertEqual(extract.language("Library hours (লাইব্রেরি)"), "en")

    def test_ordinary_english_punctuation_is_not_bijoy(self):
        text = "Fees – paid monthly • “Urgent” delivery… © 2026 Metropolitan University"
        self.assertFalse(extract.is_bijoy(text))


class HtmlTests(unittest.TestCase):
    def test_the_last_main_is_read_and_menus_and_scripts_are_skipped(self):
        html = """<html><head><title>Library | MU</title><script>var x = 1;</script></head>
        <body><main><nav>Home About</nav>Sidebar menu</main>
        <main><h1>Library</h1><p>The library opens at nine.</p><script>alert(1)</script>
        <h2>Borrowing</h2><p>Show your ID card.</p><ul><li>Two weeks</li><li>One renewal</li></ul></main>
        <footer>Contact</footer></body></html>"""
        found = extract.read_html(html)
        self.assertIsNone(found["caught"])
        self.assertEqual([p["title"] for p in found["parts"]], ["Library", "Borrowing"])
        self.assertEqual(found["parts"][0]["body"], "The library opens at nine.")
        self.assertEqual(
            found["parts"][1]["body"], "Show your ID card.\nTwo weeks\nOne renewal"
        )
        self.assertNotIn("Sidebar", str(found))

    def test_text_above_the_first_heading_takes_the_page_title(self):
        found = extract.read_html(
            "<title>Transport | MU</title><p>Buses leave at eight.</p>"
        )
        self.assertEqual(found["parts"][0]["title"], "Transport | MU")

    def test_a_telegram_post_is_one_part_with_its_lines(self):
        html = """<div class="tgme_widget_message_author">MU</div>
        <div class="tgme_widget_message_text js-message_text" dir="auto">পরীক্ষার সময় লাইব্রেরি সন্ধ্যা পর্যন্ত খোলা থাকবে।<br/>পরিচয়পত্র সঙ্গে আনুন।</div>
        <div class="tgme_widget_message_footer">1.2K views</div>"""
        found = extract.read_html(html, telegram=True)
        self.assertEqual(len(found["parts"]), 1)
        part = found["parts"][0]
        self.assertEqual(part["lang"], "bn")
        self.assertEqual(
            part["title"], "পরীক্ষার সময় লাইব্রেরি সন্ধ্যা পর্যন্ত খোলা থাকবে।"
        )
        self.assertEqual(
            part["body"],
            "পরীক্ষার সময় লাইব্রেরি সন্ধ্যা পর্যন্ত খোলা থাকবে।\nপরিচয়পত্র সঙ্গে আনুন।",
        )
        self.assertNotIn("views", part["body"])

    def test_a_page_with_no_text_is_empty(self):
        self.assertEqual(
            extract.read_html("<html><body><script>x</script></body></html>")["caught"],
            "empty",
        )


if __name__ == "__main__":
    unittest.main()
