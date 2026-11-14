"""The lines of an answer shown first, and follow-ons (Batch 19d). No models needed."""

import unittest

from lines import follows_on, lines_of, pick

TRANSCRIPT = """To get a Transcript, fill up the form and submit it. The fee depends on the delivery.

Steps:
• Download the form (the FORM link under PPC & Transcript)
• Submit the completed form to the Controller of Examination.

Fee and delivery time:
• Normal delivery (Transcript): 7 working days, BDT 1,000
• Urgent delivery (Transcript): 1 working day, BDT 1,500
• Normal delivery (PPC & Transcript): 7 working days, BDT 2,000
• Urgent delivery (PPC & Transcript): 1 working day, BDT 3,000"""

# The Bangla text names "Transcript" in Latin once, which made that line look rare
TRANSCRIPT_BN = """ট্রান্সক্রিপ্ট পেতে ফরম পূরণ করে জমা দিন। ডেলিভারির ওপর ফি নির্ভর করে।

ধাপসমূহ:
• ফরম ডাউনলোড করুন (PPC & Transcript অংশের FORM লিংক)
• পূরণ করা ফরম পরীক্ষা নিয়ন্ত্রকের কাছে জমা দিন।

ফি ও ডেলিভারির সময়:
• সাধারণ ডেলিভারি (ট্রান্সক্রিপ্ট): ৭ কর্মদিবস, ১,০০০ টাকা
• জরুরি ডেলিভারি (ট্রান্সক্রিপ্ট): ১ কর্মদিবস, ১,৫০০ টাকা
• সাধারণ ডেলিভারি (PPC ও ট্রান্সক্রিপ্ট): ৭ কর্মদিবস, ২,০০০ টাকা
• জরুরি ডেলিভারি (PPC ও ট্রান্সক্রিপ্ট): ১ কর্মদিবস, ৩,০০০ টাকা"""

FEES = """Fees, in Taka.
The same for every programme:
• Admission Fee (one time): 25,000
• Registration Fee (per term): 15,000
Monthly installment of credit fees:
• B.Sc. in CSE: 8,000
• B.Sc. in EEE: 7,000
• BBA: 7,000
• LLB (H): 8,000"""

BOTH = [TRANSCRIPT, TRANSCRIPT_BN]


def starts(text, positions):
    return [lines_of(text)[k][0][:16] for k in positions]


class LinesTest(unittest.TestCase):
    def test_a_bullet_keeps_the_line_its_list_hangs_from(self):
        lines = lines_of(TRANSCRIPT)
        self.assertEqual(len(lines), 9)
        self.assertEqual(lines[0][1], None)
        self.assertEqual(lines[2], (lines[2][0], 1))
        self.assertEqual(lines[8][1], 4)

    def test_a_rare_word_picks_its_lines(self):
        self.assertEqual(
            starts(TRANSCRIPT, pick("urgent transcript fee?", BOTH)),
            ["• Urgent deliver", "• Urgent deliver"],
        )

    def test_a_bangla_question_reads_the_english_lines_too(self):
        self.assertEqual(pick("জরুরি হলে কত?", BOTH), pick("urgent?", BOTH))

    def test_a_word_in_most_lines_picks_nothing(self):
        self.assertEqual(pick("transcript fee koto?", BOTH), [])

    def test_more_lines_than_shown_means_the_whole_answer(self):
        self.assertEqual(pick("monthly installment fees?", [FEES]), [])

    def test_a_department_in_bangla_finds_its_latin_line(self):
        self.assertEqual(
            starts(FEES, pick("সিএসই-র ফি কত?", [FEES])), ["• B.Sc. in CSE: "]
        )

    def test_a_short_answer_shows_whole_and_can_still_be_followed_on(self):
        short = "Fees:\n• Normal: 1,000\n• Urgent: 1,500"
        self.assertEqual(pick("urgent?", [short]), [])
        self.assertTrue(follows_on("urgent hole?", [short]))

    def test_texts_with_other_lines_are_not_read_together(self):
        self.assertEqual(pick("urgent?", [TRANSCRIPT, "one line only"]), [6, 8])

    def test_follow_on_only_when_every_word_is_in_the_answer(self):
        self.assertTrue(follows_on("urgent hole?", BOTH))
        self.assertTrue(follows_on("And for EEE?", [FEES]))
        self.assertFalse(follows_on("What is the hostel fee?", BOTH))
        self.assertFalse(follows_on("thanks", BOTH))
        self.assertFalse(follows_on("ok", [FEES]))
        # In the answer, but in most of its lines: about the answer, not a line of it
        self.assertFalse(follows_on("transcript?", BOTH))


if __name__ == "__main__":
    unittest.main()
