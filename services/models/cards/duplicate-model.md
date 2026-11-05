# Model card: Duplicate model

**Status: not released.** Almost every positive pair is simulated, so no score counts toward AI-NTC-03.

| Item | Value |
|---|---|
| Task | Decide whether two notices are the same notice |
| Input | A new notice and up to 200 candidates |
| Output | The best match above the threshold, or none |
| Method | Three features (text similarity, containment, matching numbers), then Logistic Regression |
| Rule first | Before the model scores a pair, two notices for different audiences are kept apart. It kept 2,159 pairs apart. The collector's exact-title match runs earlier and skips this rule |
| Threshold | 0.889, chosen for 95% precision on scores from models that never saw the pair |
| Data | 6 real repost pairs, simulated reposts of real notices, and real negatives such as "CSE Mid Term Routine" against "BBA Mid Term Routine" |

Wrongly merging two notices is the worse error, because a student then misses one of them. So precision comes first.

## Scores (count toward no target)

| Check | Precision | Recall | Wrong merges |
|---|---|---|---|
| Older pairs, unseen by the fold (267 positive, 6,744 negative) | 95.2% | 89.9% | 12 |
| Newest pairs (65 positive, 1,047 negative) | 98.4% | 93.8% | 1 |
| Newest, text similarity alone | 96.4% | 41.5% | 1 |

Read these with care:

- **Older precision is set, not found.** The threshold is chosen on those same scores to reach 95%.
- **Newest is not a clean test.** All 65 positives are simulated, because the 6 real pairs date from 2014 to 2017. A look at its misses shaped the containment feature, and nothing limits how often it is reported.

On the 152 real pairs inside the collector's 3-day window, the model made 5 merges with 0 wrong and found all 5 real reposts. An earlier check of 267 pairs, without the audience rule and with an older threshold, gave 20 merges with 15 wrong. The two figures differ in more than the rule, so they are not a clean before and after.

| Target | Needs | Result |
|---|---|---|
| AI-NTC-03 precision | 95% | No verdict: positives are simulated |
| AI-NTC-03 recall | 85% | No verdict: positives are simulated |

## Known limits

- **6 real positive pairs.** The method is tested, the real-world rate is not.
- **No Telegram post yet.** Cross-channel reposts are the real use, and none has been seen.
- **An official post never joins an unverified notice,** by the collector's rule. They stay separate until the review queue in Batch 8.
- **Exact titles skip the audience rule.** Two posts with the same title of 20 or more letters within 3 days merge, even if the bodies name different departments.
- **A hung service costs up to 10 seconds per notice.** The collector then carries on without the model.

## Reproduce

```bash
uv run train_duplicates.py
```
