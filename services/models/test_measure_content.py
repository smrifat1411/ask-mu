"""Run with: uv run python -m unittest test_measure_content

The search scoring must match ask_mu_search_content, or the threshold measured here
would not hold in the chat.
"""

import unittest

import numpy as np

import measure_content as measure

ROW_TOPICS = np.array(["fees", "library", measure.NO_TOPIC])


class SearchScoreTests(unittest.TestCase):
    def test_a_row_scores_the_better_of_its_two_vectors(self):
        scores = {"en": np.array([[0.2, 0.9]]), "bn": np.array([[0.5, 0.1]])}
        self.assertEqual(measure.better_of(scores).tolist(), [[0.5, 0.9]])
        self.assertEqual(measure.better_of(scores, ("en",)).tolist(), [[0.2, 0.9]])

    def test_the_filter_keeps_the_topic_and_rows_with_no_topic(self):
        kept = measure.keep_topic(np.array([[0.1, 0.9, 0.5]]), ROW_TOPICS, ["fees"])
        self.assertEqual(kept.tolist(), [[0.1, -np.inf, 0.5]])

    def test_a_tie_goes_to_the_earlier_key_as_in_the_search(self):
        self.assertEqual(
            measure.best_first(np.array([[0.5, 0.5, 0.9]])).tolist(), [[2, 0, 1]]
        )

    def test_a_filtered_out_row_is_never_a_hit(self):
        scores = measure.keep_topic(np.array([[0.1, 0.9, 0.5]]), ROW_TOPICS, ["fees"])
        self.assertFalse(measure.found(scores, ROW_TOPICS, ["library"], top=3)[0])

    def test_a_hit_needs_the_right_topic_within_the_top(self):
        scores = np.array([[0.1, 0.9, 0.5]])
        self.assertTrue(measure.found(scores, ROW_TOPICS, ["library"], top=1)[0])
        self.assertFalse(measure.found(scores, ROW_TOPICS, ["fees"], top=2)[0])

    def test_the_answer_is_the_best_row_left_after_the_filter(self):
        scores = measure.keep_topic(np.array([[0.1, 0.9, 0.5]]), ROW_TOPICS, ["fees"])
        top, right = measure.answer(scores, ROW_TOPICS, ["fees"])
        self.assertEqual(top.tolist(), [0.5])
        self.assertFalse(right[0])


class ThresholdTests(unittest.TestCase):
    def test_a_sweep_counts_only_what_passes(self):
        table = measure.sweep(
            np.array([0.4, 0.6, 0.8]), np.array([False, False, True]), (0.5, 0.7)
        )
        self.assertEqual(
            table,
            [
                {"threshold": 0.5, "answered": 2, "right": 1, "wrong": 1},
                {"threshold": 0.7, "answered": 1, "right": 1, "wrong": 0},
            ],
        )

    def test_a_safe_threshold_stays_safe_at_every_higher_score(self):
        top = np.array([0.5, 0.6, 0.7, 0.8])
        right = np.array([True, False, True, True])
        # 0.5 reaches 75% again only through a lucky low score, so 0.6 stops the search
        self.assertEqual(measure.lowest_safe(top, right, 0.75, (0.5, 0.6, 0.7, 0.8)), 0.7)


if __name__ == "__main__":
    unittest.main()
