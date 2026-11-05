# Model card: Language style model

**Status: not released.** It has no score on the real test set yet.

| Item | Value |
|---|---|
| Task | Label a message `bangla`, `banglish` or `english`, so the reply can match (FR-CHT-02) |
| Bangla | A rule, not a model: any Bangla letter means `bangla`, because the script shows it exactly |
| Banglish or English | TF-IDF over character n-grams (1 to 4), then Logistic Regression, C=10, on Latin text only |
| Training data | The Latin rows of the [synthetic questions](question-dataset.md). The AI spec planned form responses, which are on hold |
| Settings and versions | `generated/run.json` |

## Scores

| Measure | Result |
|---|---|
| AI-LNG-01 on the real test set, needs 97% | Pending T5.3 |
| Synthetic validation, Latin text, counts toward no target | 98.1% |
| Stand-in check, Latin text, counts toward no target | 100% of 106 |

`evaluate.py` reports all rows and Latin text only. Report the Latin score next to the total: Bangla rows pass by rule, so they lift the total without testing the model.

## Known limits

- **Short shared words.** A message like a course code or a single English word gives no real signal, and either answer can be right.
- **Mixed text.** Banglish full of English terms is common, and the training data only samples it.
- **Empty of letters.** Digits or emoji still get a Latin style, since no style fits. It only sets the reply language.
