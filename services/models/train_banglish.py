"""Train the word model that spells Bangla in Latin letters, and judge it against the rules.

Banglish has no fixed spelling, so a map from letter to letter gets a lot right and
still misses words whose sound the script does not show. A small network reads a whole
word, so it can learn those. It is judged on the Dakshina lexicon: people who speak
Bangla wrote down how they would type each word, and any spelling they wrote counts.

Settings come from the dev split alone, and the test split gets one look, for the
finished model and the rules together. The model serves only if that look shows it
winning (AI-GEN-01), so --test is what moves it into generated/banglish.

It runs on the CPU, because a network this small is faster there than on the Mac's GPU.

Usage: uv run --group train train_banglish.py --download   the lexicon, 3.8 MB
       uv run --group train train_banglish.py --hidden 128   one run, scored on dev
       uv run --group train train_banglish.py --ship         held-out check and final fit
       uv run --group train train_banglish.py --test         the one look
"""

import argparse
import hashlib
import json
import platform
import random
import re
import shutil
import subprocess
import tarfile
import time
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

import onnx
import torch
from onnxruntime.quantization import QuantType, quantize_dynamic
from torch import nn

from banglish import (
    DECODER,
    ENCODER,
    END,
    FILES,
    FIRST_LETTER,
    MAX_WORD,
    META,
    PADDING,
    START,
    Romanizer,
    read_lexicon,
    rule_based,
    score,
)
from predict import GENERATED, sha256
from train import code_version

URL = "https://storage.googleapis.com/gresearch/dakshina/dakshina_dataset_v1.0.tar"
LEXICON = GENERATED / "dakshina"
HASHES = {
    "train": "1ebdb9991d66315af330123e7ca7d72ed9ceef6c93ec353dc0f947046415fa04",
    "dev": "5d85422446dc80129506d8b21657b9283c6fb437ff90292eb62ca24aafb3e525",
    "test": "cb52e865de8f52b31d84062f50c3539a024d9717c0b1ba6c924aea2534233a69",
}
EXPERIMENTS = GENERATED / "experiments"
HELD_OUT = GENERATED / "banglish-heldout"
CANDIDATE = GENERATED / "banglish-candidate"
FOLDER = GENERATED / "banglish"
REPORT = GENERATED / "banglish-report.json"

SEED = 13
EVAL_BATCH = 512
PAUSE_BELOW = 25  # percent free. This Mac hung at 19
STOP_BELOW = 20
WATCH_EVERY = 30  # seconds


def lexicon_file(split):
    return LEXICON / f"bn.translit.sampled.{split}.tsv"


def download():
    """Read the 2 GB archive as a stream, and stop once the three small files have passed.

    Bengali comes first in it, so this reads a few MB. Only the base name of a file is
    used, so nothing in the archive can choose where it lands.
    """
    LEXICON.mkdir(parents=True, exist_ok=True)
    wanted = {lexicon_file(split).name: split for split in HASHES}
    with (
        urllib.request.urlopen(URL, timeout=60) as response,
        tarfile.open(fileobj=response, mode="r|") as archive,
    ):
        for member in archive:
            name = Path(member.name).name
            if member.isfile() and name in wanted:
                data = archive.extractfile(member).read()
                split = wanted.pop(name)
                if hashlib.sha256(data).hexdigest() != HASHES[split]:
                    raise SystemExit(
                        f"{name} is not the file this project was built on."
                    )
                (LEXICON / name).write_bytes(data)
                print(f"{name}: {len(data):,} bytes")
            if not wanted:
                return
    raise SystemExit(f"Not in the archive: {sorted(wanted)}")


def free_memory():
    if not shutil.which("memory_pressure"):
        return 100
    report = subprocess.run(["memory_pressure"], capture_output=True, text=True).stdout
    return int(re.search(r"free percentage: (\d+)%", report)[1])


def wait_for_memory(check=free_memory, sleep=time.sleep):
    """Pausing keeps the memory, so it only helps if something else lets go. Stopping frees it."""
    while (free := check()) < PAUSE_BELOW:
        if free < STOP_BELOW:
            raise SystemExit(f"{free}% memory free. Stopped before the Mac hangs.")
        print(f"{free}% memory free, paused")
        sleep(WATCH_EVERY)


def training_pairs(lexicon, targets):
    """How much each spelling counts, which decides the one spelling the model settles on.

    Weighting by the square of how many people wrote it beat every other way on dev.
    """
    rows = []
    for word, spellings in lexicon.items():
        if targets == "best":
            rows.append((word, max(sorted(spellings), key=spellings.get)))
            continue
        for spelling, count in spellings.items():
            times = {"all": 1, "counted": count, "squared": count**2}[targets]
            rows += [(word, spelling)] * times
    return rows


def length_batches(rows, size, shuffle):
    """Words of one length per batch, so no padding reaches the encoder.

    Serving reads one word with no padding at all, so training then sees the same thing.
    """
    by_length = {}
    for row in rows:
        by_length.setdefault(len(row[0]), []).append(row)
    chunks = []
    for group in by_length.values():
        shuffle.shuffle(group)
        chunks += [group[i : i + size] for i in range(0, len(group), size)]
    shuffle.shuffle(chunks)
    return chunks


class Alphabets:
    def __init__(self, source, target):
        self.source, self.target = source, target
        self.source_ids = {c: i for i, c in enumerate(source, FIRST_LETTER)}
        self.target_ids = {c: i for i, c in enumerate(target, FIRST_LETTER)}

    @classmethod
    def of(cls, rows):
        return cls(
            "".join(sorted({c for word, _ in rows for c in word})),
            "".join(sorted({c for _, spelling in rows for c in spelling})),
        )

    def words(self, words):
        return torch.tensor([[self.source_ids[c] for c in word] for word in words])

    def spellings(self, spellings):
        """The decoder's input, and what it should say at each step."""
        ids = [[self.target_ids[c] for c in s] for s in spellings]
        width = max(map(len, ids)) + 1
        padded = [row + [END] + [PADDING] * (width - len(row) - 1) for row in ids]
        target = torch.tensor(padded)
        start = torch.full((len(ids), 1), START)
        return torch.cat([start, target[:, :-1]], dim=1), target


class Speller(nn.Module):
    """A GRU reads the word both ways, and a second one writes it, looking back at each step."""

    def __init__(self, alphabets, embedding, hidden, dropout):
        super().__init__()
        self.source = nn.Embedding(len(alphabets.source) + FIRST_LETTER, embedding)
        self.encoder = nn.GRU(
            embedding, hidden // 2, batch_first=True, bidirectional=True
        )
        self.target = nn.Embedding(len(alphabets.target) + FIRST_LETTER, embedding)
        self.decoder = nn.GRU(embedding, hidden, batch_first=True)
        self.attend = nn.Linear(hidden, hidden, bias=False)
        self.out = nn.Linear(hidden * 2, len(alphabets.target) + FIRST_LETTER)
        self.dropout = nn.Dropout(dropout)

    def encode(self, word):
        memory, state = self.encoder(self.dropout(self.source(word)))
        return memory, torch.cat([state[0], state[1]], dim=-1).unsqueeze(0)

    def decode(self, tokens, state, memory):
        written, state = self.decoder(self.dropout(self.target(tokens)), state)
        weights = (self.attend(written) @ memory.transpose(1, 2)).softmax(dim=-1)
        seen = torch.cat([written, weights @ memory], dim=-1)
        return self.out(self.dropout(seen)), state


@torch.no_grad()
def greedy(model, alphabets, words):
    """The likeliest letter each time, many words at once, for a quick look at dev.

    Serving keeps more spellings open and scores about a point higher.
    """
    model.eval()
    found = {}
    for chunk in length_batches(
        [(word, None) for word in words], EVAL_BATCH, random.Random(0)
    ):
        chosen = [word for word, _ in chunk]
        memory, state = model.encode(alphabets.words(chosen))
        token = torch.full((len(chosen), 1), START)
        steps = []
        for _ in range(MAX_WORD * 2):
            logits, state = model.decode(token, state, memory)
            token = logits.argmax(dim=-1)
            steps.append(token)
            if (torch.cat(steps, dim=1) == END).any(dim=1).all():
                break
        for word, ids in zip(chosen, torch.cat(steps, dim=1).tolist()):
            ids = ids[: ids.index(END)] if END in ids else ids
            found[word] = "".join(alphabets.target[i - FIRST_LETTER] for i in ids)
    return found


def fit(rows, settings, alphabets, watch=None, log=print):
    """The training loop: predict each letter, measure the error, nudge every weight."""
    torch.manual_seed(settings["seed"])
    model = Speller(
        alphabets, settings["embedding"], settings["hidden"], settings["dropout"]
    )
    shuffle = random.Random(settings["seed"])
    optimizer = torch.optim.AdamW(
        model.parameters(), lr=settings["lr"], weight_decay=settings["weight_decay"]
    )
    steps = settings["epochs"] * len(length_batches(rows, settings["batch"], shuffle))
    schedule = torch.optim.lr_scheduler.OneCycleLR(
        optimizer, settings["lr"], total_steps=steps, pct_start=0.1
    )
    loss_of = nn.CrossEntropyLoss(
        ignore_index=PADDING, label_smoothing=settings["smoothing"]
    )
    started = checked = time.time()
    for epoch in range(settings["epochs"]):
        model.train()
        total, seen = 0.0, 0
        for chunk in length_batches(rows, settings["batch"], shuffle):
            words = alphabets.words([word for word, _ in chunk])
            inputs, target = alphabets.spellings([s for _, s in chunk])
            memory, state = model.encode(words)
            logits, _ = model.decode(inputs, state, memory)
            loss = loss_of(logits.transpose(1, 2), target)
            loss.backward()
            nn.utils.clip_grad_norm_(model.parameters(), 1.0)
            optimizer.step()
            schedule.step()
            optimizer.zero_grad()
            total += loss.item() * len(chunk)
            seen += len(chunk)
            if time.time() - checked > WATCH_EVERY:
                wait_for_memory()
                checked = time.time()
        log(f"epoch {epoch + 1}: loss {total / seen:.4f}, {time.time() - started:.0f}s")
        if watch:
            watch(model)
    return model.eval()


class EncoderFile(nn.Module):
    def __init__(self, model):
        super().__init__()
        self.model = model

    def forward(self, word):
        return self.model.encode(word)


class DecoderFile(nn.Module):
    def __init__(self, model):
        super().__init__()
        self.model = model

    def forward(self, token, state, memory):
        logits, state = self.model.decode(token.unsqueeze(1), state, memory)
        return logits[:, 0], state


def export(model, alphabets, folder, meta):
    folder.mkdir(parents=True, exist_ok=True)
    memory, state = model.encode(torch.tensor([[FIRST_LETTER] * 5]))
    letters = {0: "batch", 1: "letters"}
    common = {"opset_version": 17, "dynamo": False}
    torch.onnx.export(
        EncoderFile(model),
        (torch.tensor([[FIRST_LETTER] * 5]),),
        folder / ENCODER,
        input_names=["word"],
        output_names=["memory", "state"],
        dynamic_axes={"word": letters, "memory": letters, "state": {1: "batch"}},
        **common,
    )
    torch.onnx.export(
        DecoderFile(model),
        (torch.tensor([START]), state, memory),
        folder / DECODER,
        input_names=["token", "state", "memory"],
        output_names=["logits", "next_state"],
        dynamic_axes={
            "token": {0: "batch"},
            "state": {1: "batch"},
            "memory": letters,
            "logits": {0: "batch"},
            "next_state": {1: "batch"},
        },
        **common,
    )
    meta = {"source": alphabets.source, "target": alphabets.target, **meta}
    (folder / META).write_text(
        json.dumps(meta, indent=2, ensure_ascii=False) + "\n", "utf-8"
    )


def shrink(folder, small):
    """The same settings export.py uses, on a copy, so both files can be measured."""
    small.mkdir(parents=True, exist_ok=True)
    shutil.copy(folder / META, small / META)
    for name in (ENCODER, DECODER):
        quantize_dynamic(
            folder / name,
            small / name,
            weight_type=QuantType.QInt8,
            per_channel=True,
            op_types_to_quantize=["MatMul", "Gather"],
        )


def file_sizes(folder):
    return {name: (folder / name).stat().st_size for name in (ENCODER, DECODER)}


def versions():
    return {
        "created": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "code_version": code_version(),
        "dataset_sha256": {split: sha256(lexicon_file(split)) for split in HASHES},
        "python": platform.python_version(),
        "torch": torch.__version__,
        "onnx": onnx.__version__,
    }


def experiment(settings):
    train = read_lexicon(lexicon_file("train"))
    dev = read_lexicon(lexicon_file("dev"))
    rows = training_pairs(train, settings["targets"])
    alphabets = Alphabets.of(training_pairs(train, "all"))
    known = set(alphabets.source)
    dev = {word: s for word, s in dev.items() if known >= set(word)}
    history = []

    def watch(model):
        found = greedy(model, alphabets, list(dev))
        history.append(score(dev, found.get))
        print("  dev", {k: round(v, 4) for k, v in history[-1].items()})

    started = time.time()
    fit(rows, settings, alphabets, watch)
    result = {
        **settings,
        "train_rows": len(rows),
        "train_seconds": round(time.time() - started),
        "dev": history[-1],
        "rules_dev": score(dev, rule_based),
        "history": [round(item["word_accuracy"], 4) for item in history],
        **versions(),
    }
    EXPERIMENTS.mkdir(parents=True, exist_ok=True)
    name = "-".join(
        f"{key[0]}{settings[key]}"
        for key in ("hidden", "embedding", "dropout", "targets", "epochs", "lr", "seed")
    )
    (EXPERIMENTS / f"banglish-{name}.json").write_text(
        json.dumps(result, indent=2, ensure_ascii=False) + "\n", "utf-8"
    )
    print(
        json.dumps(
            {k: result[k] for k in ("dev", "rules_dev", "train_seconds")}, indent=2
        )
    )


def measure(folder, lexicon):
    """The score of a served file, through the same loop that serves it."""
    model = Romanizer(folder)
    started = time.perf_counter()
    found = {word: model.decode(word) for word in lexicon}
    seconds = time.perf_counter() - started
    return {
        **score(lexicon, found.get),
        "ms_per_word": round(seconds * 1000 / len(lexicon), 3),
        "bytes": file_sizes(folder),
    }


def ship(settings):
    """Measure the rounding on a held-out fit, then fit on everything but the test split."""
    train = read_lexicon(lexicon_file("train"))
    dev = read_lexicon(lexicon_file("dev"))

    alphabets = Alphabets.of(training_pairs(train, "all"))
    model = fit(training_pairs(train, settings["targets"]), settings, alphabets)
    full, small = HELD_OUT / "full", HELD_OUT / "int8"
    export(model, alphabets, full, {})
    shrink(full, small)
    # Both are measured, and the full file serves. ONNX has no 8-bit GRU, so most of the
    # weights stay as they are: rounding saves 13% of 2 MB and no time.
    held_out = {"full": measure(full, dev), "int8": measure(small, dev)}
    print(json.dumps(held_out, indent=2))

    # Holding dev out was how the settings were chosen. Now they are fixed, so the model
    # learns from those words too, and the test split judges exactly the file that serves.
    everything = train | dev
    alphabets = Alphabets.of(training_pairs(everything, "all"))
    rows = training_pairs(everything, settings["targets"])
    model = fit(rows, settings, alphabets)
    export(
        model,
        alphabets,
        CANDIDATE,
        {
            **settings,
            **versions(),
            "final_rows": len(rows),
            "final_words": len(everything),
            "held_out": held_out,
            "rules_dev": score(dev, rule_based),
        },
    )
    print(f"{CANDIDATE}: run --test for the one look")


def test():
    """The one look. The rules and the finished model meet, and the winner serves."""
    if REPORT.exists():
        raise SystemExit("The test split has had its look. See banglish-report.json.")
    lexicon = read_lexicon(lexicon_file("test"))
    rules = score(lexicon, rule_based)
    model = measure(CANDIDATE, lexicon)
    won = (
        model["word_accuracy"] > rules["word_accuracy"] and model["cer"] < rules["cer"]
    )
    report = {
        "looks": 1,
        "created": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "code_version": code_version(),
        "dataset_sha256": sha256(lexicon_file("test")),
        "rules": rules,
        "model": model,
        "model_beats_rules": won,  # AI-GEN-01
    }
    REPORT.write_text(json.dumps(report, indent=2) + "\n", "utf-8")
    print(json.dumps(report, indent=2))
    if not won:
        raise SystemExit("The rules won, so the model does not serve (AI-GEN-01).")
    FOLDER.mkdir(exist_ok=True)
    for name in FILES:
        (CANDIDATE / name).replace(FOLDER / name)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--download", action="store_true")
    parser.add_argument("--hidden", type=int, default=256)
    parser.add_argument("--embedding", type=int, default=64)
    parser.add_argument("--dropout", type=float, default=0.2)
    parser.add_argument(
        "--targets", choices=("all", "counted", "squared", "best"), default="squared"
    )
    parser.add_argument("--epochs", type=int, default=15)
    parser.add_argument("--lr", type=float, default=2e-3)
    parser.add_argument("--batch", type=int, default=128)
    parser.add_argument("--smoothing", type=float, default=0.0)
    parser.add_argument("--weight-decay", type=float, default=0.01)
    parser.add_argument("--seed", type=int, default=SEED)
    parser.add_argument(
        "--ship", action="store_true", help="held-out check and final fit"
    )
    parser.add_argument(
        "--test", action="store_true", help="the one look at the test split"
    )
    args = parser.parse_args()

    if args.download:
        download()
        return
    if args.test:
        test()
        return
    settings = {
        key: getattr(args, key)
        for key in (
            "hidden",
            "embedding",
            "dropout",
            "targets",
            "epochs",
            "lr",
            "batch",
            "smoothing",
            "weight_decay",
            "seed",
        )
    }
    wait_for_memory()
    (ship if args.ship else experiment)(settings)


if __name__ == "__main__":
    main()
