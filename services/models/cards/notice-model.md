# Model card: Notice model

**Status: not released.** No person has checked the labels yet, and two categories have no test rows. The notices are real, but every score below measures agreement with unchecked labels, so all of them are provisional.

| Item | Value |
|---|---|
| Task | Give a notice one of 8 categories |
| Input | Title and body, cut to the embedder's token limit |
| Output | Category and confidence. Department and batch come from `audience.py`, a fixed-list rule |
| Method | The knowledge embedder turns the text into 384 numbers, then Logistic Regression (`C=1`, balanced class weights) chooses |
| Threshold | 0.3. Below it the category is `general`, and the original notice stays visible |
| Training data | [Notice dataset](notice-dataset.md): 394 real notices and 103 synthetic rows |
| Settings | `train_notices.py`. The fitted model stores the hash of its embedder, and the service refuses a mismatch |

The spec listed fine-tuned XLM-RoBERTa or MuRIL as candidates. They were not needed: this model reuses the embedder that knowledge search already loads, so the service runs no second network.

## Scores on the newest notices

75 notices from 2024-06-01 on, looked at once, for the finished model. It learned only from older notices.

| Model | Accuracy | Macro F1 | Class cancel recall | Exam change recall | Bangla |
|---|---|---|---|---|---|
| Majority | 17.3% | 0.049 | 0 of 10 | 1 of 1 | 1 of 8 |
| Keywords | 62.7% | 0.636 | 0 of 10 | 0 of 1 | 1 of 8 |
| TF-IDF | 84.0% | 0.846 | 9 of 10 | 0 of 1 | 4 of 8 |
| **Embeddings** | **92.0%** | **0.871** | **10 of 10** | **1 of 1** | **8 of 8** |

Per category: holiday 0.977 (22), exam 0.929 (13), event 0.923 (13), class change 0.909 (16), general 0.824 (9), result 0.667 (2). Admission and payment have no rows here, so macro F1 covers 6 of 8 categories.

TF-IDF did better on exam (0.960) and result (1.000), and worse on event (0.636) and class change (0.800). The Hub's exam section also sets `exam` from the source itself, which changed nothing on this set.

| Target | Needs | Result |
|---|---|---|
| AI-NTC-01 macro F1 | 0.85 | 0.871 on 6 of 8 categories. Provisional |
| AI-NTC-02 class cancel recall | 95% | 10 of 10, 95% range 72% to 100%. Too few to prove |
| AI-NTC-02 exam change recall | 95% | 1 of 1. Too few to mean anything |
| Human labels, Cohen's kappa | 0.75 | Waiting on a person. `notice_second_labels.csv` is empty, and it will be the first human check |

## Choices made on the older notices

Cross-validation on 319 older notices, 5 folds, 3 shuffles. Near-twin notices fall on both sides of a fold, so these read high, and the newest notices are the honest score.

| Option | Macro F1 at 0.3 | Accuracy | Bangla check |
|---|---|---|---|
| TF-IDF | 0.934 | 94.5% | 71.0% |
| Embeddings, balanced on every row (kept) | 0.929 | 95.8% | 93.5% |
| Embeddings, balanced on real rows only | 0.908 | 95.3% | 87.1% |
| Embeddings, no class weights | 0.947 | 95.8% | 93.5% |

- **Class weights stay balanced.** Real-row weights were worse. "No weights" looks better only through `payment`, which has one row: every other category scored the same.
- **The threshold stays 0.3.** Scores are flat from 0.0 to 0.6, and the gains above 0.3 come to one notice of 319. Recall stayed 100% at every threshold, but only 4 exam change notices sit in the older set.
- The Bangla check is 31 Bangla notices written by the template author. It counts toward no target, and only 2 older notices are in Bangla, so cross-validation cannot show this. It also steered the data: Bangla training rows were added after it scored 16.1%, so 93.5% shows that bug is fixed, not how the model reads Bangla.

## Known limits

- **Admission has no real notice,** and payment and result have 3 between them. Those categories rest on synthetic rows.
- **Bangla is 8 test notices.** 8 of 8 says the method works, not how well. Most Bangla training rows are synthetic.
- **No person has checked the labels.** A second pass against the guide changed 3 labels, with no person involved. It catches slips and replaces nothing.
- **A new embedder means a new fit.** `train_notices.py --ship` must run after `train_knowledge.py`.

## Reproduce

Export the text first, as the top of `train_notices.py` shows. Then:

```bash
uv run --group train train_knowledge.py
uv run train_notices.py --compare
uv run train_notices.py --ship
```

`--test` refuses a second look unless `--again` records it.
