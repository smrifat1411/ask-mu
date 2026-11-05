"""Turn a fine-tuned model into one small file that runs without PyTorch.

Training needs PyTorch and a GPU. Serving needs neither, and the VPS has 4 GB for
everything. So the network is written to ONNX, a plain description of its maths, and
its weights are stored as 8-bit integers instead of 32-bit floats. That makes the file
about a quarter of the size. Always check the score after, because rounding costs a little.

Usage: uv run --group train export.py <folder>            a topic or category model
       uv run --group train export.py <folder> --pooled   an embedding model
"""

import sys
from pathlib import Path

import torch
from onnxruntime.quantization import QuantType, quantize_dynamic
from transformers import (
    AutoModel,
    AutoModelForSequenceClassification,
    AutoTokenizer,
)

FULL = "model.onnx"
SMALL = "model.int8.onnx"


class Pooled(torch.nn.Module):
    """The pooling from train_knowledge.py, inside the file, so serving cannot differ."""

    def __init__(self, encoder):
        super().__init__()
        self.encoder = encoder

    def forward(self, input_ids, attention_mask):
        tokens = self.encoder(
            input_ids=input_ids, attention_mask=attention_mask
        ).last_hidden_state
        mask = attention_mask.unsqueeze(-1).to(tokens.dtype)
        pooled = (tokens * mask).sum(dim=1) / mask.sum(dim=1).clamp(min=1e-9)
        return torch.nn.functional.normalize(pooled, dim=-1)


class Logits(torch.nn.Module):
    def __init__(self, classifier):
        super().__init__()
        self.classifier = classifier

    def forward(self, input_ids, attention_mask):
        return self.classifier(
            input_ids=input_ids, attention_mask=attention_mask
        ).logits


def export(folder, pooled=False):
    folder = Path(folder)
    if pooled:
        network = Pooled(AutoModel.from_pretrained(folder))
    else:
        network = Logits(AutoModelForSequenceClassification.from_pretrained(folder))
    network = network.eval()
    sample = AutoTokenizer.from_pretrained(folder)(
        ["a sample sentence", "another one"], padding=True, return_tensors="pt"
    )
    axes = {0: "batch", 1: "tokens"}
    torch.onnx.export(
        network,
        (sample["input_ids"], sample["attention_mask"]),
        folder / FULL,
        input_names=["input_ids", "attention_mask"],
        output_names=["output"],
        dynamic_axes={"input_ids": axes, "attention_mask": axes, "output": {0: "batch"}},
        opset_version=17,
        dynamo=False,
    )
    quantize_dynamic(
        folder / FULL,
        folder / SMALL,
        weight_type=QuantType.QInt8,
        # One scale per column. With one scale per table, a few large weights squash the
        # rest: that cost the embedder 4 points on Bangla, and this costs under 1
        per_channel=True,
        # Gather is the embedding table, which is most of a multilingual model
        op_types_to_quantize=["MatMul", "Gather"],
    )
    size = (folder / SMALL).stat().st_size / 1e6
    print(f"{folder / SMALL}: {size:.0f} MB")


if __name__ == "__main__":
    export(sys.argv[1], "--pooled" in sys.argv)
