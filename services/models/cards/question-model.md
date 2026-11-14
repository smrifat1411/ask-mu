# Model card: Question model

**Status: not released.** It has no score on the real test set yet. Every number here is synthetic.

| Item | Value |
|---|---|
| Task | Assign one of 32 topics to a message of up to 500 characters |
| Output | Topic, confidence, and whether confidence reaches the threshold |
| Method | The average of two models: a fine-tuned MuRIL network and TF-IDF over character n-grams (2 to 5) with Logistic Regression, C=100 |
| Network | `google/muril-base-cased`, embedding table frozen, 6 epochs, lr 1e-4, batch 32, served as one ONNX file of 495 MB: the word table int8, the products float (since 2026-11-15, below) |
| Threshold | 0.506, measured on the average of the served file and a TF-IDF fitted on the train split |
| Training data | [Synthetic questions](question-dataset.md) |
| Settings and versions | `generated/topics/meta.json` and `generated/run.json`: code, dataset hash, seed, library versions |
| Fallback | Below the threshold, chat says it is unsure and gives the office contact (FR-CHT-05) |

Settings are chosen on the train split and held-out templates. The shipped models are then fitted on all rows, so every template reaches them. The threshold stays from the held-out run. If the network file is missing, TF-IDF serves alone.

## Scores on the real test set

Pending T5.3. Fill this from `uv run evaluate.py`.

| Target | Needs | Result |
|---|---|---|
| AI-QST-01 overall | 90% | Pending |
| AI-QST-01 each language style | 85% | Pending |
| AI-QST-02 correct among answered | 95% | Pending |
| AI-QST-03 out of scope declined | 90% | Pending |
| AI-GEN-01 beats baselines | Yes | Pending |
| AI-GEN-04 p95 without a GPU | Under 500 ms | Pending on the VPS. `/understand` 7.8 ms on the development laptop |

## Why this model (counts toward no target)

Mean of 3 template splits, on templates never seen in training.

| Model | Overall | Banglish | Bangla | English | Coverage | Out of scope declined |
|---|---|---|---|---|---|---|
| TF-IDF | 79.4% | 87.8% | 66.6% | 76.8% | 60.6% | 94.8% |
| XLM-R, frozen embeddings | 86.9% | 85.2% | 87.5% | 89.1% | 74.0% | 90.6% |
| XLM-R + TF-IDF | 88.2% | 88.5% | 86.2% | 89.4% | 76.4% | 92.3% |
| MuRIL, frozen embeddings | 90.1% | 88.8% | 94.9% | 87.5% | 84.4% | 90.7% |
| **MuRIL + TF-IDF** | **90.6%** | **89.8%** | **95.0%** | 87.2% | 83.8% | 93.3% |

Both MuRIL rows pass AI-GEN-03 against TF-IDF. The average won on the same rows: over 5,021 rows it alone was right on 35 and MuRIL alone on 14, and among 312 out-of-scope rows it alone declined 12 and MuRIL alone 3. Rows from one template are not independent, so these counts look stronger than they are. Its threshold also moved less, 0.26 to 0.60 against 0.56 to 0.99. TF-IDF adds no real cost.

## The shipped run (counts toward no target)

Held-out templates of the saved dataset, split 13.

| File | Overall | Banglish | Bangla | English | Coverage | Answered correctly | Out of scope declined |
|---|---|---|---|---|---|---|---|
| Full size | 92.2% | 92.8% | 95.2% | 87.7% | 85.3% | 95.0% | 97.3% |
| int8, which serves | 91.7% | 92.7% | 94.2% | 87.2% | 83.3% | 95.0% | 97.3% |

**This run flatters the model.** The same settings on the same split scored 88.3% in the comparison above, so training randomness alone moves this by 3 to 4 points. Quote the 3-split mean, not this.

## Batch 15 retrain (2026-11-12, counts toward no target)

Two topics added (`about_university`, `clubs`), "is the university open tomorrow" templates for `academic_calendar`, and three Banglish spellings ("khola" as "khula", from a real question from Sylhet). New templates move every random draw, so the held-out split is a different one and its numbers do not compare with the table above.

| int8, held-out split of this run | Overall | Banglish | Bangla | English | Coverage | Answered correctly | Out of scope declined | Threshold |
|---|---|---|---|---|---|---|---|---|
| Before (table above) | 91.7% | 92.7% | 94.2% | 87.2% | 83.3% | 95.0% | 97.3% | 0.567 |
| After | 92.3% | 91.9% | 96.0% | 89.2% | 88.1% | 95.0% | 97.3% | 0.51 |
| Float products (2026-11-15), same weights | 92.5% | 92.2% | 96.0% | 89.2% | 88.5% | 95.1% | 96.4% | 0.506 |

The fixed stand-in set is the fair comparison: overall 94.4% to 93.9% (Banglish 90.8% to 89.4%, one question), answered 79.6% to 85.4%, of which correct 99.2% to 95.0%, out of scope declined 20 to 19 of 20. The lower threshold answers more and is right less often, at the 95% it is set for. The 7 wrong answers are near the threshold between class topics; none involves a new topic. A message holding a student ID now scores about 0.51 for `exam_seat`, on the line.

## The TF-IDF half on its own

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

| Measure | Served | TF-IDF alone |
|---|---|---|
| Overall | 94.4% | 93.8% |
| Banglish | 90.8% | 92.3% |
| Bangla | 98.2% | 100% |
| English | 95.1% | 87.8% |
| Answered | 79.6%, of which 99.2% correct | 70.4%, of which 99.1% correct |
| Out of scope declined | 100% of 20 | 100% of 20 |

**Do not read this as the model's level.** One author wrote both sets, so these questions sit close to the templates, and the shipped models trained on every template. That is why TF-IDF looks so strong here, even a little ahead on Banglish and Bangla. Expect real scores to be lower. This check shows only that the whole path works.

## Known limits

- **The threshold comes from synthetic data and moves with the split,** from 0.26 to 0.60. Real precision may differ from 95%. Check it on the real test set, and retune only on data outside that set.
- **Confidence is a score, not a probability.** It has not been calibrated, so do not show it to users as a percentage.
- **Out of scope:** an unusual message can land on a real topic with high confidence.
- **The two halves must match.** The service refuses a network from another dataset, but it compares only the dataset hash. After changing TF-IDF settings, run `finetune.py --ship` again by hand.
- **The embedding table is frozen.** The network cannot change what a word means, only how it uses it. Bangla and Banglish spellings it has not met go through its subword pieces.

## Reproduce

```bash
uv run generate.py && uv run train.py
uv run --group train finetune.py --base google/muril-base-cased \
  --freeze-embeddings --lr 1e-4 --epochs 6 --ship
```

## Float products (2026-11-15, counts toward no target)

The int8 file read differently on the VPS: "urgent hole?" was out of scope on the Mac and thanks live. ONNX Runtime rounds an int8 product's activations per row on the Mac's ARM (KleidiAI) and per tensor on x86; with KleidiAI turned off, the Mac gave the server's answer. So the products are now float on the same stored weights (`export.py --float-matmuls`; the full-size network was not kept), and the word table stays int8. The Mac and the server give the same 186 of 186 topics with no difference in the numbers. The threshold, chosen again as `finetune.py --ship` chooses it, is 0.506 (row above). On the stand-in set 155 of 165 topics are right (156 for the old file on the Mac, 152 on the server). Cost on the VPS, 1 CPU: 86 ms a question against 54, and 1.35 GB at rest against 0.98.
