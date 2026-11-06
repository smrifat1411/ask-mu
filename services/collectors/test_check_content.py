"""The content checker must refuse a wrong figure: that is its only job."""

import unittest

from check_content import check_all, check_row, check_source, numbers

URL = "https://metrouni.edu.bd/sites/admission/programme-fee-structure"
GOOD = {
    "key": "fees-undergraduate",
    "kind": "admission",
    "topic": "fees",
    "title_en": "Undergraduate fees",
    "title_bn": "স্নাতক ফি",
    "body_en": "Admission fee: Tk 25,000. Email info@metrouni.edu.bd",
    "body_bn": "ভর্তি ফি: ২৫,০০০ টাকা। ইমেইল info@metrouni.edu.bd",
    "source_url": URL,
}
PAGE = "<p>Admission Fee 25,000</p><a href='mailto:info@metrouni.edu.bd'>mail</a>"


class CheckContent(unittest.TestCase):
    def test_bangla_digits_and_commas_read_as_the_same_figure(self):
        self.assertEqual(numbers("২৫,০০০"), numbers("25000"))

    def test_a_good_row_passes(self):
        self.assertEqual(check_row(GOOD), [])
        self.assertEqual(check_source(GOOD, {URL: PAGE}), [])

    def test_a_changed_bangla_figure_is_refused(self):
        row = {**GOOD, "body_bn": GOOD["body_bn"].replace("২৫", "২৬")}
        self.assertTrue(any("figures differ" in p for p in check_row(row)))

    def test_a_figure_not_on_the_source_page_is_refused(self):
        row = {
            **GOOD,
            "body_en": GOOD["body_en"].replace("25", "26"),
            "body_bn": GOOD["body_bn"].replace("২৫", "২৬"),
        }
        self.assertEqual(check_row(row), [])
        self.assertTrue(check_source(row, {URL: PAGE}))

    def test_a_changed_email_is_refused(self):
        row = {**GOOD, "body_bn": GOOD["body_bn"].replace("info@", "fake@")}
        self.assertTrue(any("emails or links" in p for p in check_row(row)))

    def test_a_page_never_saved_is_refused(self):
        self.assertTrue(check_source(GOOD, {}))

    def test_a_key_used_twice_is_refused(self):
        rows = [("a.jsonl", 1, GOOD), ("a.jsonl", 2, GOOD)]
        self.assertTrue(any("twice" in p for p in check_all(rows)))


if __name__ == "__main__":
    unittest.main()
