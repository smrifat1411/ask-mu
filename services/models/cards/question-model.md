# Model card: Question model (baseline)

**Status: not released.** It has no score on the real test set yet. It is the baseline that the Batch 6 transformers must beat.

| Item | Value |
|---|---|
| Task | Assign one of 30 topics to a message of up to 500 characters |
| Output | Topic, confidence, and whether confidence reaches the threshold |
| Method | TF-IDF over character n-grams (2 to 5), then Logistic Regression, C=100 |
| Training data | [Synthetic questions](question-dataset.md) |
| Settings and versions | `generated/run.json`: code, dataset hash, seed, library versions |
| Fallback | Below the threshold, chat says it is unsure and gives the office contact (FR-CHT-05) |

Settings are chosen on the train split and held-out templates. The shipped model is then fitted on all rows, so every template reaches it. The threshold stays from the held-out run.

## Scores on the real test set

Pending T5.3. Fill this from `uv run evaluate.py`.

| Target | Needs | Result |
|---|---|---|
| AI-QST-01 overall | 90% | Pending |
| AI-QST-01 each language style | 85% | Pending |
| AI-QST-02 correct among answered | 95% | Pending |
| AI-QST-03 out of scope declined | 90% | Pending |
| AI-GEN-01 beats baselines | Yes | Pending |
| AI-GEN-04 p95 without a GPU | Under 500 ms | Pending on the VPS. 1.4 ms on the development laptop |

## Synthetic validation (counts toward no target)

These come from the model fitted on the train split, on templates it never saw.

| Measure | Saved run (seed 13) | 8 different splits: mean, sd, range |
|---|---|---|
| Overall | 79.3% | 81.2%, 2.8, 76.2 to 85.1 |
| Banglish | 92.1% | 87.7%, 3.8, 82.2 to 92.2 |
| Bangla | 66.7% | 69.2%, 4.7, 60.3 to 76.8 |
| English | 67.5% | 82.2%, 7.0, 67.5 to 91.2 |
| Keyword baseline | 59.5% | 61.9%, 1.8, 59.5 to 65.3 |
| Majority baseline | 6.7% | |
| Threshold | 0.76 | 0.72, 0.09, 0.54 to 0.86 |
| Answered | 58.8% | 63.9%, 7.9, 53.7 to 78.6 |
| Out of scope declined | 95.5% | 95.1%, 2.8, 91.3 to 100 |

A random row split scored 99.5% where the template split scored 78.0%, on the same rows without augmentation. That gap is why this data is split by template.

## Stand-in check (counts toward no target)

`standin_questions.csv` holds 165 questions from the template author, scored with `uv run evaluate.py --stand-in`. Three exact matches with the training data are left out, so 162 are scored. It is not the real test set.

| Measure | Result |
|---|---|
| Overall | 93.8% (keywords 57.4%, majority 12.3%) |
| Banglish | 92.3% |
| Bangla | 100% |
| English | 87.8% |
| Answered | 70.4%, of which 99.1% correct |
| Out of scope declined | 100% of 20 |

**Do not read this as the model's level.** Bangla scored 100% here and about 69% on held-out templates. One author wrote both sets, so these questions sit close to the templates, and the shipped model trained on every template. Expect real scores to be lower. This check shows only that the whole path works and that the model beats keywords.

## Known limits

- **Bangla is the weakest style in all 8 splits.** Character features cannot carry what the model learned from Latin text over to Bangla script. Expect AI-QST-01 per style to be the hardest target here.
- **The threshold moves with the split,** from 0.54 to 0.86, and it comes from synthetic data. Real precision may differ from 95%. Check it on the real test set, and retune only on data outside that set.
- **Confidence is a score, not a probability.** It has not been calibrated, so do not show it to users as a percentage.
- **Out of scope:** an unusual message can land on a real topic with high confidence.

## Reproduce

```bash
uv run generate.py && uv run train.py
```
