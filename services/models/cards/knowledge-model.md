# Model card: Knowledge search

**Status: not released.** Every score here comes from synthetic questions or from the template author, so AI-KNW-01 has no verdict. The content rows are real, but they are drafts no person has reviewed.

| Item | Value |
|---|---|
| Task | Put a question near the row that answers it, and return the top 3 |
| Input | A question, or a content row as title and body, cut to 128 tokens |
| Output | 384 numbers, scaled to length 1, so a dot product is a cosine |
| Method | `intfloat/multilingual-e5-small`, contrastive fine-tuning, 3 epochs, batch 32, lr 3e-5 |
| Training data | 56 public pages and 3,953 synthetic questions. Each batch uses the other questions' pages as wrong answers, and a page that also answers the question is hidden |
| Served file | One ONNX file, 182 MB: the word table int8 with per-channel scales, the products float (since 2026-11-15: int8 products read differently on the server's x86, question-model card). Best row the same as the full-size model's for 97.3% of 186 questions, against 91.4% for the old file on the Mac and 73.7% on the server. The notice model reads the same file |
| Search | The better of a row's English and Bangla vectors, filtered by the topic from `/understand` |
| Chat threshold | 0.60 on the best score, to be measured again on real questions. Below it, the chat says it is unsure |
| Settings | `train_knowledge.py`, `measure_content.py`. Results in `generated/knowledge-report.json` and `generated/content-report.json` |

## Batch 15 retrain (2026-11-12, counts toward no target)

91 stand-in pages (35 new: university, IQAC, research, leadership, committees, two schools, 14 clubs) and 163 measured rows (61 new, all drafts). The validation questions changed with the templates, so the held-out numbers below and the older tables measure different questions.

- **The same rows and the same questions, deployed models against new** (`standin_questions.csv` through the chat's path, 60 questions whose topic has rows): reach search 53 to 57, answered at 0.60 46 to 51, right topic 43 to 49.
- **Held-out, this run:** top 3 with the true topic's filter 95.1% (Banglish 89.8%, Bangla 100%, English 98.9%); `clubs` 100%, `about_university` 81.8%, `academic_calendar` 83.9%. Misses sit in two Banglish templates: "when was MU founded" and the new "is the university open tomorrow", which landed in validation, so the held-out embedder never saw it and misses it.
- **The held-out path at 0.60 is right 95.6% (498 of 521),** and needs 0.85 to stay 99% right; on the earlier split it was 99.3% at 0.60. The wrong answers come from old rows with no topic (`service-id-card`, `service-degree-requirements`) and `steps-undergraduate`. The shipped embedder's lift on trained wording grew from 0.085 to 0.117 near 0.5 to 0.7. 0.60 stays until real questions exist.
- **Three cheap Banglish fixes did not help, measured on the earlier split:** a third Banglish vector per row (Banglish top 3 81.1% to 79.9%); Banglish questions turned into Bangla script with the Dakshina lexicon (right answers at 0.60 236 to 266 of 344, but nonsense over 0.60 257 to 468 of 1733); Dakshina spellings as augmentation, rejected on sight ("test" as "teesta", "cost" as "coast").
- **Known, not new:** "mess er khoroch koto" is answered with `fees-payment-methods` by both the deployed (0.649) and the new (0.710) models, because the question model reads any "X er khoroch koto" as fees.
- **A new embedder needs new vectors on the server:** `content.py --reembed` (RUNBOOK, New models).

## Real content (counts toward no target)

102 rows: 41 admission and 61 service, 34 of them with no topic. 684 held-out questions in the 12 topics that have rows: 344 Banglish, 197 Bangla, 143 English. A hit means a row of the right topic is in the top 3. Rows are embedded as the loader embeds them and scored as `ask_mu_search_content` scores them. Neither embedder ever saw a content row.

**Which embedder gave which number.** `generated/embedder-heldout` never saw these templates, so its numbers are the honest ones. `generated/embedder` serves, but it trained on these templates, so its numbers here flatter it. It appears only to show its score scale.

Each cell is no filter → filter by the question's true topic. The true topic is a ceiling, because the chat only has a predicted one.

| Model | Vectors | Overall | Banglish | Bangla | English |
|---|---|---|---|---|---|
| TF-IDF | English | 50.1 → 79.4 | 67.2 → 80.8 | 18.3 → 82.2 | 53.1 → 72.0 |
| TF-IDF | Bangla | 43.0 → 54.7 | 34.6 → 39.5 | 52.3 → 75.1 | 50.3 → 62.9 |
| TF-IDF | Better of both | 59.9 → 77.3 | 67.2 → 80.8 | 52.3 → 75.1 | 53.1 → 72.0 |
| Held-out embedder | English | 85.1 → 95.8 | 82.0 → 93.0 | 88.3 → 98.5 | 88.1 → 98.6 |
| Held-out embedder | Bangla | 86.7 → 96.2 | 78.5 → 93.6 | 95.4 → 98.5 | 94.4 → 99.3 |
| **Held-out embedder** | **Better of both** | **87.4 → 96.6** | 81.1 → 94.5 | 94.4 → 99.0 | 93.0 → 98.6 |
| Shipped embedder (flattered) | English | 94.3 → 99.4 | 90.1 → 98.8 | 98.0 → 100 | 99.3 → 100 |
| Shipped embedder (flattered) | Bangla | 91.2 → 99.3 | 86.6 → 98.6 | 96.5 → 100 | 95.1 → 100 |
| Shipped embedder (flattered) | Better of both | 93.3 → 99.4 | 88.7 → 98.8 | 97.5 → 100 | 98.6 → 100 |

The better of both stays, as the design says: best overall with the filter, and no style loses much against one language alone.

### Filter by topic: yes

This is the path a message takes, with `/understand` and the embedder both from the held-out run. 580 of the 684 questions reach search, and 560 of those have the right topic.

| Held-out models | Overall | Banglish | Bangla | English |
|---|---|---|---|---|
| Top 3, no filter | 91.0% | 84.6% | 99.4% | 97.3% |
| Top 3, predicted topic | 95.7% | 96.8% | 93.6% | 95.5% |
| First row, no filter | 79.0% | 68.9% | 90.4% | 91.1% |
| First row, predicted topic | 92.8% | 92.3% | 92.3% | 94.6% |

The first row is what the chat answers from, and the filter wins it in every style. Without it, topics with few rows drown: `one_stop` scores 22.2% and `transcript` 50.0%, against 88.9% and 100% with the true topic.

The cost is a wrong topic, which the filter cannot undo. 20 of the 580 were misrouted, 10 of them in Bangla, which is why Bangla's top 3 falls. No filter would have put the right topic first for 10 of the 20. Always pass the topic: with `p_topic` null the search also holds the 195 directory rows, though they cost little (87.3% against 87.4%).

### Threshold: 0.60

Best score with no filter, as 5th percentile / median / 95th percentile, and the share at 0.60 or above.

| Questions | Held-out embedder | At 0.60 | Shipped embedder | At 0.60 |
|---|---|---|---|---|
| Right topic first | 0.42 / 0.75 / 0.88 | 79.3% | 0.57 / 0.77 / 0.87 | 91.3% |
| Wrong topic first | 0.33 / 0.56 / 0.77 | 43.4% | 0.61 / 0.70 / 0.75 | 96.1% |
| Best row of a wrong topic, every question | 0.29 / 0.53 / 0.75 | 36.4% | 0.28 / 0.60 / 0.75 | 50.0% |
| Best row with no topic, every question | 0.25 / 0.38 / 0.61 | 5.3% | 0.26 / 0.42 / 0.74 | 19.9% |
| `out_of_scope`, 584 questions | 0.26 / 0.45 / 0.71 | 14.7% | 0.26 / 0.43 / 0.70 | 13.5% |
| Topics with no rows, 3,180 questions | 0.31 / 0.48 / 0.69 | 15.3% | 0.29 / 0.47 / 0.67 | 13.6% |

Right and wrong overlap heavily, so no threshold works alone: the filter removes wrong topics, and the threshold catches what is left. Neither embedder trained on `out_of_scope` or on topics with no rows, so those rows are fair for both.

Answers given, and how many had the wrong topic first, at each threshold, with the filter on:

| Threshold | Held-out path, 580 reach search | Stand-in, shipped models, 52 reach search |
|---|---|---|
| 0.50 | 490, 12 wrong | 52, 6 wrong |
| 0.55 | 462, 4 wrong | 49, 5 wrong |
| **0.60** | **428, 3 wrong** | **45, 3 wrong** |
| 0.65 | 378, 1 wrong | 41, 3 wrong |
| 0.70 | 330, 0 wrong | 33, 1 wrong |
| 0.75 | 247, 0 wrong | 22, 1 wrong |

**The shipped embedder's scale.** On the same questions it scores 0.046 higher on average. Near the threshold, for the 160 questions the held-out embedder scores 0.5 to 0.7, the lift is 0.076 mean and 0.085 median. On the 52 stand-in questions it never saw, the lift is 0.000 mean and -0.002 median. So the lift is memory of the templates, not a different scale.

**Why 0.60 for the shipped embedder.**

- The held-out path stays 99% right from 0.54 upward, on honest numbers.
- Wording close to a template gets about 0.08 from the shipped embedder, which puts the same point at 0.62. New wording gets nothing, which leaves it at 0.54.
- A wrong answer is worse than a fallback, so the choice sits at the high end. The stand-in's three plain mistakes score 0.55 to 0.58 and all fall below 0.60.
- The three wrong at 0.60 on the stand-in are lost ID card questions labelled `one_stop`, answered by `service-id-card`, which names the Registrar's office. They stay counted as wrong. Raising to 0.65 removes none of them and gives up 4 right answers.

At 0.60 the held-out path answers 428 of 684 questions, 425 of them with the right topic first. The rest get the fallback or another route.

### Stand-in, end to end (counts toward nothing)

`standin_questions.csv` through `/understand`, then search, with the shipped models. 162 questions after three exact matches with training data, and 59 of them expect a topic that has rows. One author wrote these and the templates, so expect real scores to be lower.

| Step | Questions |
|---|---|
| Reach search | 52 of 59. The other 7 are not confident, and get the fallback |
| Expected topic in the top 3, no filter | 48 |
| Expected topic in the top 3, topic filter | 52 |
| Expected topic in the top 3, filter and threshold 0.60 | 45 of 59, 76.3% (Wilson 64.0% to 85.3%) |
| Expected topic first, filter and threshold 0.60 | 42 |
| `out_of_scope` reaching search | 0 of 20 |

### Content problems

No content file changed. Every flagged opening does name its subject, and the misses below come from sibling rows.

- **Openings.** Title plus opening fits the 128 tokens in every row: longest 104 English, 121 Bangla. Asked as a question, every title finds its own row in the top 3, except `steps-readmission` on the shipped embedder (4th). Four rows miss with their opening line alone, each behind a sibling, and none is unclear to read: `service-supplementary-exam-apply`, `programmes-short`, `service-probation-graduate`, `service-degree-requirements`.
- **Cut text.** 48 English and 66 Bangla rows pass 128 tokens, so their tails are not searched. Search still returns the whole row.
- **Never in a top 3, no filter or true-topic filter.** Held-out embedder: 7 rows, `calendar-summer-2026-supplementary-results` and 6 with no topic. Shipped embedder: 42 rows, 16 of them with a topic. These templates ask general questions, and the shipped embedder settles on a few rows per topic, so narrow rows lose. Their own titles still find them.
- **Near-duplicates.** `fees-graduate` and `fees-undergraduate` (vector 0.963), `calendar-academic-year-terms` and `deadline-terms-university` (0.948, the same 3 terms from one page, under different topics), `documents-graduate` and `documents-undergraduate` (0.938, text 0.958), `steps-graduate` and `steps-undergraduate` (text 0.957), `deadline-graduate-test` and `deadline-undergraduate-test` (text 0.902), `service-ppc-apply` and `service-transcript-apply` (text 0.876).
- **Rows with no topic are hard to reach.** Asked as a question, 11 of the 68 titles of the 34 such rows reach search. The rest are declined, get the fallback or take another route, whatever the search could have found.

## Scores on the stand-in pages (count toward no target)

Batch 6, before the content rows existed. Top 3 on 864 questions from templates the model never saw. A hit means any page of the right topic is in the top 3.

| Model | Overall | Banglish | Bangla | English |
|---|---|---|---|---|
| TF-IDF | 56.3% | 69.2% | 37.9% | 50.6% |
| Pretrained | 55.7% | 56.8% | 49.4% | 61.9% |
| Fine-tuned, full size | 87.5% | 93.1% | 81.4% | 82.4% |
| **Fine-tuned, int8 (the file that serves)** | **87.2%** | 92.4% | 81.8% | 81.8% |

## Topics it never trained on

`library`, `career` and `scholarship` left out of training, 185 questions. Batch 7 adds pages, so this shows what a new page gets.

| Run | Overall | Banglish | Bangla | English |
|---|---|---|---|---|
| Pretrained | 57.8% | 66.7% | 27.3% | 70.8% |
| Fine-tuned, seed 13 | 56.2% | 67.5% | 18.2% | 70.8% |
| Fine-tuned, seed 14 | 71.4% | 81.2% | 38.6% | 83.3% |
| Fine-tuned, seed 15 | 71.4% | 77.8% | 45.5% | 87.5% |
| Fine-tuned, mean of 3 | 66.3% | 75.5% | 34.1% | 80.5% |

The same data moved 15 points with the seed. None of these runs is the shipped file, which comes from a fit on every topic. Expect a new topic to score well below 87%, and Bangla worst of all, until its questions join the training data.

| Target | Needs | Result |
|---|---|---|
| AI-KNW-01 top 3 | 90% | No verdict: synthetic and template-author questions, draft rows |
| AI-GEN-04 p95 without a GPU | Under 500 ms | Pending on the VPS. `/search` 4.6 ms on the development laptop |

## Known limits

- **Any row of a topic counts as a hit, and that hides the worst mistake.** The fee tables are nearly one vector. On 12 hand-written fee questions the shipped embedder put the right table first for 3 and in the top 3 for 10, with scores about 0.02 apart, and "mba fee koto" gets the undergraduate table. The threshold cannot see this, because both rows score high. So the chat offers rows within 0.05 of the best one under its answer, closed. That puts the right table on screen for 10 of 12, with the held-out embedder 9 of 12, but the wrong table can still lead. About half of answers have such a row (270 of 504, held-out 187 of 428), so asking first on every near tie would slow most answers. The Batch 6 scores have the same limit: for 180 of the 864 questions, "registrar office" passes if another office page comes up.
- **A question about another university passes.** "how much is the fee at nsu" scores 0.90 on a fee row. Only `/understand` stops these, and it let 2 of 110 held-out `out_of_scope` questions through, both about North South University, at 0.74 and 0.82 on the shipped embedder.
- **A wrong topic can still score high.** With the shipped embedder and the held-out `/understand`, 14 answers at 0.60 are wrong, 10 of them fee questions misrouted onto `service-course-repetition` at up to 0.80. That mix overstates it, since the shipped `/understand` trained on those templates, but the shipped embedder would need 0.79 to stay 99% right there, and the threshold is no defence against a wrong topic.
- **A topic with no approved row falls to rows with no topic.** With every row approved this is hidden. Until the review finishes, the best no-topic row reaches 0.60 for 5.3% of questions on the held-out embedder and 19.9% on the shipped one.
- **Bangla is weakest on new topics.** Pages are in English, so Bangla questions depend on what training taught.
- **Gradient checkpointing is on, to fit in memory.** PyTorch does not restore the random state on Apple GPUs, so dropout masks differ in the second pass and the gradients are a little noisier. Scores are measured after this, and the fit needs it: without it, training passes 6 GB.
- **The rows will change.** They are drafts, and 0.60 comes from synthetic and template-author questions. Measure again when real questions exist.

## Reproduce

```bash
uv run --group train train_knowledge.py
uv run train_notices.py --ship
uv run measure_content.py
```

The second command is needed because the notice model reads the embedder's numbers. The third needs no training, and reads the content files as they stand.
