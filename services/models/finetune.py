"""Fine-tune a pretrained multilingual encoder on the question topics.

Pretrained means it already knows how language works. Fine-tuning puts a small new
layer on top that chooses a topic, then trains the whole network a little on our data.
The loop below is written out by hand so every step of training can be read.

Scores here are synthetic and count toward no target (AI spec, section 9).
Usage: uv run --group train finetune.py --base xlm-roberta-base --seed 13
       uv run --group train finetune.py --base xlm-roberta-base --ship
A run with --ship serves the network averaged with TF-IDF, so run it only for a model
that has earned that (AI-GEN-03). Delete generated/topics to go back to TF-IDF alone.
"""

import argparse
import json
import random
import time
from collections import Counter
from datetime import datetime, timezone

import numpy as np
import torch
from transformers import (
    AutoModelForSequenceClassification,
    AutoTokenizer,
    get_linear_schedule_with_warmup,
)

from compare_models import tfidf_scores
from export import FULL, export
from generate import DATASET, SEED, build, parse
from predict import GENERATED, Network, average, softmax
from text import MAX_TOKENS, TOPICS, normalize
from train import (
    TEST_SET,
    by_style,
    check_small_file,
    code_version,
    dataset_rows,
    report,
    sha256,
    without_test_questions,
)

EXPERIMENTS = GENERATED / "experiments"
FOLDER = GENERATED / "topics"
HELD_OUT = GENERATED / "topics-heldout"
EVAL_BATCH = 128
GPU_MEMORY = 0.5  # share of the size Metal recommends: about 6 GB on the 16 GB Mac


def device():
    if not torch.backends.mps.is_available():
        return "cpu"
    # PyTorch's default limit is 1.7 times this size, more than all of a 16 GB Mac, so
    # training could hang the machine. With a limit it gets a clean out of memory error.
    torch.mps.set_per_process_memory_fraction(GPU_MEMORY)
    return "mps"


def batches(items, size, shuffle=None):
    order = list(range(len(items)))
    if shuffle is not None:
        shuffle.shuffle(order)
    for start in range(0, len(order), size):
        yield [items[i] for i in order[start : start + size]]


def encode(tokenizer, texts, where):
    return tokenizer(
        [normalize(text) for text in texts],
        padding=True,
        # The GPU compiles a program per tensor shape, so a few fixed lengths run far
        # faster than a new length in every batch
        pad_to_multiple_of=16,
        truncation=True,
        max_length=MAX_TOKENS,
        return_tensors="pt",
    ).to(where)


def class_weights(topics, labels):
    """Rare topics count for more, the same balance the Logistic Regression baseline uses."""
    counts = Counter(topics)
    weights = [len(topics) / (len(labels) * counts[label]) for label in labels]
    return torch.tensor(weights, dtype=torch.float32)


def fit(
    base,
    texts,
    topics,
    labels,
    epochs,
    lr,
    batch,
    seed,
    log=print,
    after_epoch=None,
    freeze_embeddings=False,
):
    """The training loop: predict, measure the error, nudge every weight, repeat."""
    torch.manual_seed(seed)
    where = device()
    tokenizer = AutoTokenizer.from_pretrained(base)
    model = AutoModelForSequenceClassification.from_pretrained(
        base,
        num_labels=len(labels),
        id2label=dict(enumerate(labels)),
        label2id={label: i for i, label in enumerate(labels)},
    ).to(where)

    if freeze_embeddings:
        # Most of a multilingual model is this table, and each trainable weight costs three
        # more copies in memory. Freezing it about halves what training needs.
        model.get_input_embeddings().requires_grad_(False)

    index = {label: i for i, label in enumerate(labels)}
    rows = [(text, index[topic]) for text, topic in zip(texts, topics)]
    steps = epochs * -(-len(rows) // batch)
    trainable = [weight for weight in model.parameters() if weight.requires_grad]
    optimizer = torch.optim.AdamW(trainable, lr=lr, weight_decay=0.01)
    # Start gently, so the random new layer cannot wreck the pretrained weights
    schedule = get_linear_schedule_with_warmup(optimizer, int(steps * 0.06), steps)
    loss_of = torch.nn.CrossEntropyLoss(weight=class_weights(topics, labels).to(where))
    shuffle = random.Random(seed)

    model.train()
    started = time.time()
    for epoch in range(epochs):
        total, seen = 0.0, 0
        for chunk in batches(rows, batch, shuffle):
            inputs = encode(tokenizer, [text for text, _ in chunk], where)
            target = torch.tensor([label for _, label in chunk], device=where)
            loss = loss_of(model(**inputs).logits, target)
            loss.backward()
            torch.nn.utils.clip_grad_norm_(trainable, 1.0)
            optimizer.step()
            schedule.step()
            optimizer.zero_grad()
            total += loss.item() * len(chunk)
            seen += len(chunk)
        log(f"epoch {epoch + 1}: loss {total / seen:.4f}, {time.time() - started:.0f}s")
        if after_epoch:
            after_epoch(model.eval(), tokenizer)
            model.train()
    return model.eval(), tokenizer


@torch.no_grad()
def probabilities(model, tokenizer, texts):
    where = next(model.parameters()).device
    scores = [
        model(**encode(tokenizer, chunk, where)).logits.softmax(dim=-1).cpu().numpy()
        for chunk in batches(texts, EVAL_BATCH)
    ]
    return np.concatenate(scores)


def save_small(model, tokenizer, folder):
    model.save_pretrained(folder)
    tokenizer.save_pretrained(folder)
    export(folder)
    # Only the small file serves, and these two are hundreds of megabytes each
    for name in ("model.safetensors", FULL):
        (folder / name).unlink()


def ship(args):
    """Choose the threshold on the small file that will serve, then fit on every row."""
    _, rows = dataset_rows()
    train = [row for row in rows if row["split"] == "train"]
    validation = [row for row in rows if row["split"] == "validation"]
    check = [row["text"] for row in validation]
    labels = list(TOPICS)

    def fitted(chosen):
        return fit(
            args.base,
            [row["text"] for row in chosen],
            [row["topic"] for row in chosen],
            labels,
            args.epochs,
            args.lr,
            args.batch,
            SEED,
            freeze_embeddings=args.freeze_embeddings,
        )

    # The final TF-IDF has seen these templates, so this one is fitted on the train split
    tfidf = tfidf_scores(train, validation)
    model, tokenizer = fitted(train)
    full_size = report(
        validation, average(tfidf, probabilities(model, tokenizer, check)), labels
    )
    save_small(model, tokenizer, HELD_OUT)
    del model
    network = Network(HELD_OUT)
    small = report(
        validation,
        average(tfidf, np.array([softmax(network(normalize(text))) for text in check])),
        labels,
    )
    check_small_file(full_size["validation"], small["validation"])

    model, tokenizer = fitted(rows)
    save_small(model, tokenizer, FOLDER)
    meta = {
        "labels": labels,
        "threshold": small["threshold"],
        "base": args.base,
        "epochs": args.epochs,
        "lr": args.lr,
        "batch": args.batch,
        "freeze_embeddings": args.freeze_embeddings,
        "seed": SEED,
        "created": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "code_version": code_version(),
        "dataset_sha256": sha256(DATASET),
        "test_set_sha256": sha256(TEST_SET),
        "final_rows": len(rows),
        "held_out_full_size": full_size,
        "held_out_small_file": small,
    }
    (FOLDER / "meta.json").write_text(json.dumps(meta, indent=2) + "\n", "utf-8")
    print(json.dumps({k: meta[k] for k in ("held_out_full_size", "held_out_small_file")}, indent=2))


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--base", required=True)
    parser.add_argument("--seed", type=int, default=13, help="which template split")
    parser.add_argument("--epochs", type=int, default=4)
    parser.add_argument("--lr", type=float, default=3e-5)
    parser.add_argument("--batch", type=int, default=32)
    parser.add_argument("--limit", type=int, help="use fewer rows, for a timing check")
    parser.add_argument("--freeze-embeddings", action="store_true")
    parser.add_argument("--ship", action="store_true", help="make this the served model")
    args = parser.parse_args()

    if args.ship:
        ship(args)
        return

    rows = without_test_questions(build(parse(), args.seed))
    train = [row for row in rows if row["split"] == "train"]
    validation = [row for row in rows if row["split"] == "validation"]
    if args.limit:
        random.Random(args.seed).shuffle(train)
        train = train[: args.limit]

    labels = list(TOPICS)
    started = time.time()
    validation_text = [row["text"] for row in validation]

    def watch(model, tokenizer):
        """Loss on seen data keeps falling, so only unseen wording shows when to stop."""
        scores = probabilities(model, tokenizer, validation_text)
        predicted = np.array(labels)[scores.argmax(axis=1)]
        print("  validation", {k: round(v, 3) for k, v in by_style(validation, predicted).items()})

    model, tokenizer = fit(
        args.base,
        [row["text"] for row in train],
        [row["topic"] for row in train],
        labels,
        args.epochs,
        args.lr,
        args.batch,
        args.seed,
        after_epoch=watch,
        freeze_embeddings=args.freeze_embeddings,
    )
    scores = probabilities(model, tokenizer, validation_text)
    result = {
        "base": args.base,
        "seed": args.seed,
        "epochs": args.epochs,
        "lr": args.lr,
        "batch": args.batch,
        "freeze_embeddings": args.freeze_embeddings,
        "train_rows": len(train),
        "validation_rows": len(validation),
        "train_seconds": round(time.time() - started),
        **report(validation, scores, labels),
    }
    EXPERIMENTS.mkdir(parents=True, exist_ok=True)
    frozen = "-frozen" if args.freeze_embeddings else ""
    name = f"{args.base.replace('/', '_')}-seed{args.seed}-e{args.epochs}-lr{args.lr}{frozen}"
    (EXPERIMENTS / f"{name}.json").write_text(json.dumps(result, indent=2) + "\n", "utf-8")
    np.save(EXPERIMENTS / f"{name}.npy", scores.astype(np.float32))
    print(json.dumps(result, indent=2))


if __name__ == "__main__":
    main()
