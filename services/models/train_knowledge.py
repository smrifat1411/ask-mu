"""Train knowledge search: put a question near the page that answers it.

An embedding model turns text into a list of numbers, so that texts with the same
meaning land close together. Pretrained models already do this across languages, but
Banglish barely exists in their training data. Fine-tuning pulls each question towards
its page and away from the others.

knowledge_pages.jsonl holds the public pages as stand-ins for approved content, which
Batch 7 writes. Questions here are synthetic, so no score counts toward AI-KNW-01.
Usage: uv run --group train train_knowledge.py
"""

import json
import random
import time

import numpy as np
import torch
from transformers import AutoModel, AutoTokenizer

from export import export
from finetune import batches, device
from generate import SEED, build, parse
from knowledge import (
    RELEVANT,
    UNSEEN_TOPICS,
    load_pages,
    rank,
    report,
    tfidf_ranks,
)
from predict import GENERATED, Network
from text import MAX_TOKENS, passage_text, query_text
from train import check_small_file, without_test_questions

BASE = "intfloat/multilingual-e5-small"
FOLDER = GENERATED / "embedder"
HELD_OUT = GENERATED / "embedder-heldout"

TEMPERATURE = 0.05  # small, so the right page must win clearly
EPOCHS = 3
LR = 3e-5
BATCH = 32

def embed(model, tokenizer, texts):
    """The average of the token vectors, scaled to length 1 so a dot product is a cosine."""
    where = next(model.parameters()).device
    inputs = tokenizer(
        texts,
        padding=True,
        pad_to_multiple_of=16,
        truncation=True,
        max_length=MAX_TOKENS,
        return_tensors="pt",
    ).to(where)
    tokens = model(**inputs).last_hidden_state
    mask = inputs["attention_mask"].unsqueeze(-1).to(tokens.dtype)
    pooled = (tokens * mask).sum(dim=1) / mask.sum(dim=1).clamp(min=1e-9)
    return torch.nn.functional.normalize(pooled, dim=-1)


@torch.no_grad()
def embed_all(model, tokenizer, texts):
    model.eval()
    return np.concatenate(
        [embed(model, tokenizer, chunk).cpu().numpy() for chunk in batches(texts, 64)]
    )


def fit(rows, pages, seed, epochs=EPOCHS):
    """Contrastive learning: within a batch, each question must pick its own page.

    The other questions' pages act as the wrong answers, so no negatives need labelling.
    A page that also answers this question is hidden, or the loss would punish a right
    answer. Many questions here share a page, which makes this step matter.
    """
    torch.manual_seed(seed)
    where = device()
    tokenizer = AutoTokenizer.from_pretrained(BASE)
    model = AutoModel.from_pretrained(BASE).to(where)
    # Every weight here is trained, so this job needs the most memory. Layers are worked
    # out again in the backward pass instead of being kept. NOTE: PyTorch does not restore
    # the MPS random state, so that second pass draws new dropout masks. The gradients are
    # a little noisier than without this, which is why the score is measured after it.
    model.gradient_checkpointing_enable(
        gradient_checkpointing_kwargs={"use_reentrant": False}
    )
    optimizer = torch.optim.AdamW(model.parameters(), lr=LR, weight_decay=0.01)
    by_slug = {page["slug"]: page for page in pages}
    shuffle = random.Random(seed)
    started = time.time()

    model.train()
    for epoch in range(epochs):
        total, seen = 0.0, 0
        for chunk in batches(rows, BATCH, shuffle):
            slugs = [shuffle.choice(RELEVANT[row["topic"]]) for row in chunk]
            questions = embed(model, tokenizer, [query_text(row["text"]) for row in chunk])
            answers = embed(
                model, tokenizer, [passage_text(by_slug[slug]["passage"]) for slug in slugs]
            )
            scores = questions @ answers.T / TEMPERATURE
            hidden = torch.tensor(
                [
                    [
                        i != j and slug in RELEVANT[row["topic"]]
                        for j, slug in enumerate(slugs)
                    ]
                    for i, row in enumerate(chunk)
                ],
                device=where,
            )
            scores = scores.masked_fill(hidden, float("-inf"))
            target = torch.arange(len(chunk), device=where)
            loss = torch.nn.functional.cross_entropy(scores, target)
            loss.backward()
            torch.nn.utils.clip_grad_norm_(model.parameters(), 1.0)
            optimizer.step()
            optimizer.zero_grad()
            total += loss.item() * len(chunk)
            seen += len(chunk)
        print(
            f"epoch {epoch + 1}: loss {total / seen:.4f}, {time.time() - started:.0f}s"
        )
    return model.eval(), tokenizer


def model_ranks(model, tokenizer, rows, pages):
    return rank(
        embed_all(model, tokenizer, [query_text(row["text"]) for row in rows]),
        embed_all(model, tokenizer, [passage_text(page["passage"]) for page in pages]),
    )


def main():
    pages = load_pages()
    known = {page["slug"] for page in pages}
    missing = {slug for slugs in RELEVANT.values() for slug in slugs} - known
    if missing:
        raise SystemExit(f"No such pages: {sorted(missing)}")

    rows = [
        row
        for row in without_test_questions(build(parse(), SEED))
        if row["topic"] in RELEVANT
    ]
    train = [row for row in rows if row["split"] == "train"]
    validation = [row for row in rows if row["split"] == "validation"]
    unseen = [row for row in validation if row["topic"] in UNSEEN_TOPICS]
    results = {"pages": len(pages), "train_rows": len(train)}

    results["tfidf"] = report(validation, tfidf_ranks(validation, pages), pages)
    plain = AutoModel.from_pretrained(BASE).to(device())
    tokenizer = AutoTokenizer.from_pretrained(BASE)
    results["pretrained"] = report(
        validation, model_ranks(plain, tokenizer, validation, pages), pages
    )
    results["pretrained_unseen_topics"] = report(
        unseen, model_ranks(plain, tokenizer, unseen, pages), pages
    )
    del plain

    print("Without the unseen topics")
    model, tokenizer = fit(
        [row for row in train if row["topic"] not in UNSEEN_TOPICS], pages, SEED
    )
    results["tuned_unseen_topics"] = report(
        unseen, model_ranks(model, tokenizer, unseen, pages), pages
    )
    del model

    print("With every topic")
    model, tokenizer = fit(train, pages, SEED)
    results["tuned"] = report(
        validation, model_ranks(model, tokenizer, validation, pages), pages
    )
    model.save_pretrained(HELD_OUT)
    tokenizer.save_pretrained(HELD_OUT)
    del model
    export(HELD_OUT, pooled=True)
    # The score that counts is of the small file that will serve, not the training weights
    network = Network(HELD_OUT)
    results["tuned_int8"] = report(
        validation,
        rank(
            np.array([network(query_text(row["text"])) for row in validation]),
            np.array([network(passage_text(page["passage"])) for page in pages]),
        ),
        pages,
    )

    check_small_file(results["tuned"], results["tuned_int8"])

    print("Final fit on all rows")
    model, tokenizer = fit(rows, pages, SEED)
    model.save_pretrained(FOLDER)
    tokenizer.save_pretrained(FOLDER)
    del model
    export(FOLDER, pooled=True)

    results["note"] = (
        "Questions are synthetic and pages are stand-ins. Counts toward no target."
    )
    (GENERATED / "knowledge-report.json").write_text(
        json.dumps(results, indent=2) + "\n", "utf-8"
    )
    print(json.dumps(results, indent=2))


if __name__ == "__main__":
    main()
