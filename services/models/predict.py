"""Load the trained models and answer one message.

The service and the evaluation both call this, so the score measures the same path
that users get.
"""

import json
from dataclasses import dataclass
from pathlib import Path

import joblib
import sklearn
from sklearn.pipeline import Pipeline

from text import is_bangla

GENERATED = Path(__file__).parent / "generated"


@dataclass(frozen=True)
class Models:
    intent: Pipeline
    language: Pipeline
    run: dict

    def language_of(self, text):
        """The script settles Bangla exactly, so the model only sees Latin text."""
        return "bangla" if is_bangla(text) else str(self.language.predict([text])[0])

    def understand(self, text):
        scores = self.intent.predict_proba([text])[0]
        best = scores.argmax()
        confidence = float(scores[best])
        return {
            "language": self.language_of(text),
            "topic": str(self.intent.classes_[best]),
            "confidence": round(confidence, 4),
            "confident": confidence >= self.run["intent"]["threshold"],
        }


def load(folder=GENERATED):
    run = json.loads((folder / "run.json").read_text("utf-8"))
    # A model loaded under another scikit-learn version can give wrong answers silently
    if run["sklearn"] != sklearn.__version__:
        raise RuntimeError(
            f"models were trained with scikit-learn {run['sklearn']}, "
            f"this is {sklearn.__version__}. Run train.py again."
        )
    # NOTE: joblib can run code from a file, so only load what train.py wrote here
    return Models(
        joblib.load(folder / "intent.joblib"),
        joblib.load(folder / "language.joblib"),
        run,
    )
