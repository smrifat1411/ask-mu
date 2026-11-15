"""Load the trained models and answer one request.

The service and the evaluation both call this, so the score measures the same path
that users get.
"""

import hashlib
import json
from dataclasses import dataclass
from pathlib import Path

import joblib
import numpy as np
import onnxruntime
import sklearn
from sklearn.pipeline import Pipeline
from tokenizers import Tokenizer

from audience import audience
from banglish import FILES as BANGLISH_FILES
from banglish import Romanizer, to_banglish
from duplicates import different_audience, features
from spelling import Speller
from text import MAX_TOKENS, is_bangla, normalize, notice_text, passage_text, query_text

GENERATED = Path(__file__).parent / "generated"
# NOTE: the name is older than float products; only the word tables are int8 (export.py)
NETWORK_FILE = "model.int8.onnx"
VOCABULARY = "vocabulary.json"
FALLBACK_CATEGORY = "general"


def cpu_quota(path=Path("/sys/fs/cgroup/cpu.max")):
    """The container's CPU limit. ONNX Runtime counts the host's cores, and more threads
    than the limit get the container throttled (7 of 15 questions on the VPS, 2026-11-15)."""
    try:
        quota, period = path.read_text().split()
        return max(1, int(quota) // int(period))
    except (OSError, ValueError):
        return 0  # no limit, or not Linux: ONNX Runtime's own choice


def sha256(path):
    return hashlib.sha256(path.read_bytes()).hexdigest() if path.exists() else None


class Network:
    """A fine-tuned network in ONNX form, so serving needs no PyTorch."""

    def __init__(self, folder):
        self.tokenizer = Tokenizer.from_file(str(folder / "tokenizer.json"))
        self.tokenizer.no_padding()
        self.tokenizer.enable_truncation(MAX_TOKENS)
        options = onnxruntime.SessionOptions()
        options.intra_op_num_threads = cpu_quota()
        # Waiting threads that spin use up the limit too (VPS, 165 questions, outputs
        # identical: p95 198 ms with the defaults, 98 ms with 2 threads, 65 ms without spinning)
        options.add_session_config_entry("session.intra_op.allow_spinning", "0")
        self.session = onnxruntime.InferenceSession(
            str(folder / NETWORK_FILE), options, providers=["CPUExecutionProvider"]
        )
        meta = folder / "meta.json"
        self.meta = json.loads(meta.read_text("utf-8")) if meta.exists() else {}

    def __call__(self, text):
        encoded = self.tokenizer.encode(text)
        return self.session.run(
            None,
            {
                "input_ids": np.array([encoded.ids], dtype=np.int64),
                "attention_mask": np.array([encoded.attention_mask], dtype=np.int64),
            },
        )[0][0]


def softmax(logits):
    scaled = np.exp(logits - logits.max())
    return scaled / scaled.sum()


def average(tfidf, network):
    """They make different mistakes, so together they beat either one alone."""
    return (tfidf + network) / 2


@dataclass(frozen=True)
class Models:
    intent: Pipeline  # TF-IDF, which serves alone until a network joins it
    language: Pipeline
    run: dict
    notice: dict | None = None  # a model over embeddings, and its threshold
    duplicates: dict | None = None  # vectorizer, model and threshold
    embedder: Network | None = None
    topics: Network | None = None  # the fine-tuned question model
    banglish: Romanizer | None = None  # the word model, absent until it beats the rules
    speller: Speller | None = None  # absent in a model folder from before Batch 18

    def language_of(self, text):
        """The script settles Bangla exactly, so the model only sees Latin text."""
        return "bangla" if is_bangla(text) else str(self.language.predict([text])[0])

    def topic_scores(self, text):
        """Labels, scores and threshold of whichever question model is serving."""
        tfidf = self.intent.predict_proba([text])[0]
        if not self.topics:
            return self.intent.classes_, tfidf, self.run["intent"]["threshold"]
        meta = self.topics.meta
        classes = list(self.intent.classes_)
        columns = [classes.index(label) for label in meta["labels"]]
        network = softmax(self.topics(normalize(text)))
        return meta["labels"], average(tfidf[columns], network), meta["threshold"]

    def readings(self, text):
        """As typed, then with mistyped words put back, if that changes anything."""
        typed = normalize(text)
        corrected = self.speller(text) if self.speller else typed
        return [typed] if corrected == typed else [typed, corrected]

    def understand(self, text):
        """The reading the model is surer of, and as typed on a tie.

        A real word the speller does not know can still be "corrected" into another
        word, which usually leaves the model less sure, so this keeps the right reading.
        The language comes from the text as typed. `reading` is what to search with.
        """
        scored = [(self.topic_scores(reading), reading) for reading in self.readings(text)]
        (labels, scores, threshold), reading = max(
            scored, key=lambda item: item[0][1].max()
        )
        best = scores.argmax()
        confidence = float(scores[best])
        return {
            "language": self.language_of(text),
            "topic": str(labels[best]),
            "confidence": round(confidence, 4),
            "confident": confidence >= threshold,
            "reading": reading,
        }

    def read_notice(self, title, body, category=None):
        """A category from the source itself beats any guess, so the model is skipped."""
        confidence = None
        if category is None:
            model = self.notice["model"]
            vector = self.embedder(passage_text(notice_text(title, body)))
            scores = model.predict_proba([vector])[0]
            best = scores.argmax()
            confidence = round(float(scores[best]), 4)
            category = (
                str(model.classes_[best])
                if scores[best] >= self.notice["threshold"]
                else FALLBACK_CATEGORY
            )
        return {
            "category": category,
            "confidence": confidence,
            **audience(title, category),
        }

    def same_notice(self, notice, candidates):
        """The best candidate above the threshold, or none. Merging wrongly is the worse error."""
        text = notice_text(notice["title"], notice["body"])
        others = [
            (candidate["id"], notice_text(candidate["title"], candidate["body"]))
            for candidate in candidates
        ]
        allowed = [
            (identity, other)
            for identity, other in others
            if not different_audience(text, other)
        ]
        if not allowed:
            return {"id": None, "score": 0.0}
        table = [
            features(self.duplicates["vectorizer"], text, other) for _, other in allowed
        ]
        scores = self.duplicates["model"].predict_proba(table)[:, 1]
        best = scores.argmax()
        return {
            "id": allowed[best][0] if scores[best] >= self.duplicates["threshold"] else None,
            "score": round(float(scores[best]), 4),
        }

    def embed(self, text, kind):
        prepared = query_text(text) if kind == "query" else passage_text(text)
        return [round(float(value), 6) for value in self.embedder(prepared)]

    def to_banglish(self, text):
        return to_banglish(text, self.banglish.word)


def check_version(trained_with, script):
    # A model loaded under another scikit-learn version can give wrong answers silently
    if trained_with != sklearn.__version__:
        raise RuntimeError(
            f"models were trained with scikit-learn {trained_with}, "
            f"this is {sklearn.__version__}. Run {script} again."
        )


def load(folder=GENERATED):
    run = json.loads((folder / "run.json").read_text("utf-8"))
    check_version(run["sklearn"], "train.py")
    # NOTE: joblib can run code from a file, so only load what the training scripts wrote
    notice = joblib.load(folder / "notice.joblib")
    duplicates = joblib.load(folder / "duplicates.joblib")
    check_version(notice["sklearn"], "train_notices.py --ship")
    check_version(duplicates["sklearn"], "train_duplicates.py")
    # The notice model reads the embedder's numbers, so a new embedder needs a new fit
    if notice["embedder_sha256"] != sha256(folder / "embedder" / NETWORK_FILE):
        raise RuntimeError("The embedder changed. Run train_notices.py --ship again.")
    # Present only once a network has earned the place (AI-GEN-03)
    topics = Network(folder / "topics") if (folder / "topics").exists() else None
    # Its threshold was measured on the average, so both must come from the same data
    if topics and topics.meta["dataset_sha256"] != run["dataset_sha256"]:
        raise RuntimeError("TF-IDF and the network differ. Run finetune.py --ship again.")
    # Without it the service still runs, and the web app replies in Bangla (AI spec, 6)
    words = folder / "banglish"
    banglish = Romanizer(words) if all((words / f).exists() for f in BANGLISH_FILES) else None
    # Words the network's tokenizer has whole are real, so the speller leaves them alone
    whole = {w.lower() for w in topics.tokenizer.get_vocab() if not w.startswith("##")} if topics else ()
    vocabulary = folder / VOCABULARY
    speller = Speller.load(vocabulary, whole) if vocabulary.exists() else None
    return Models(
        joblib.load(folder / "intent.joblib"),
        joblib.load(folder / "language.joblib"),
        run,
        notice,
        duplicates,
        Network(folder / "embedder"),
        topics,
        banglish,
        speller,
    )
