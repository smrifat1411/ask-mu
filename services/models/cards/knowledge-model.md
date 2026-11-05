# Model card: Knowledge search

**Status: not released.** Questions are synthetic and the pages are stand-ins for the approved content Batch 7 writes, so no score counts toward AI-KNW-01.

| Item | Value |
|---|---|
| Task | Put a question near the page that answers it, and return the top 3 |
| Input | A question, or a page as title and text, cut to 128 tokens |
| Output | 384 numbers, scaled to length 1, so a dot product is a cosine |
| Method | `intfloat/multilingual-e5-small`, contrastive fine-tuning, 3 epochs, batch 32, lr 3e-5 |
| Training data | 56 public pages and 3,953 synthetic questions. Each batch uses the other questions' pages as wrong answers, and a page that also answers the question is hidden |
| Served file | One int8 ONNX file, 118 MB, with per-channel scales. The notice model reads the same file |
| Settings | `train_knowledge.py`. Results in `generated/knowledge-report.json` |

## Scores (count toward no target)

Top 3 on 864 questions from templates the model never saw. A hit means any page of the right topic is in the top 3.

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
| AI-KNW-01 top 3 | 90% | No verdict: synthetic questions, stand-in pages |
| AI-GEN-04 p95 without a GPU | Under 500 ms | Pending on the VPS. `/search` 4.6 ms on the development laptop |

## Known limits

- **Any page of a topic counts as a hit.** For 180 of the 864 questions, "registrar office" passes if another office page comes up.
- **Bangla is weakest on new topics.** Pages are in English, so Bangla questions depend on what training taught.
- **Gradient checkpointing is on, to fit in memory.** PyTorch does not restore the random state on Apple GPUs, so dropout masks differ in the second pass and the gradients are a little noisier. Scores are measured after this, and the fit needs it: without it, training passes 6 GB.
- **The pages will change.** Batch 7 replaces them, and this must be measured again on the approved content.

## Reproduce

```bash
uv run --group train train_knowledge.py
uv run train_notices.py --ship
```

The second command is needed because the notice model reads the embedder's numbers.
