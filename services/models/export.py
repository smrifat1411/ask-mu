"""Turn a fine-tuned model into one small file that runs without PyTorch.

Training needs PyTorch and a GPU. Serving needs neither. So the network is written to
ONNX, a plain description of its maths, and its word table, most of a multilingual
model, is stored as 8-bit integers. Looking up a row and scaling it back is exact.

The matrix products stay float. Int8 products round every activation too, and ONNX
Runtime does that differently per CPU: on the Mac's ARM it rounds each row (KleidiAI),
on the server's x86 the whole tensor at once. The same file then gave different topics
("urgent hole?" was out of scope on the Mac and thanks on the server), and the embedder's
best row matched the full model for 74% of questions on the server against 91% on the
Mac. Float products give the same numbers on both (step-18-owner-asks.md, "Float models").

Usage: uv run --group train export.py <folder>            a topic or category model
       uv run --group train export.py <folder> --pooled   an embedding model
       uv run --group train export.py <folder> --float-matmuls
           an old all-int8 file whose full-size model is gone: its products made float
"""

import sys
from pathlib import Path

import numpy as np
import onnx
import torch
from onnx import helper, numpy_helper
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
        # rest: that cost the embedder 4 points on Bangla
        per_channel=True,
        # Gather only: the tables. MatMul stays float (above)
        op_types_to_quantize=["Gather"],
    )
    size = (folder / SMALL).stat().st_size / 1e6
    print(f"{folder / SMALL}: {size:.0f} MB")


def float_matmuls(path):
    """Each int8 product (DynamicQuantizeLinear, MatMulInteger, Cast, Mul) becomes one
    MatMul on its weights scaled back, so the stored weights are kept exactly."""
    model = onnx.load(path)
    graph = model.graph
    tables = {i.name: i for i in graph.initializer}
    producer = {output: node for node in graph.node for output in node.output}
    readers = {}
    for node in graph.node:
        for name in node.input:
            readers.setdefault(name, []).append(node)
    gone, added = set(), []
    for node in graph.node:
        if node.op_type != "MatMulInteger":
            continue
        rounding = producer[node.input[0]]
        (cast,) = readers[node.output[0]]
        (scaled,) = readers[cast.output[0]]
        product = producer[next(n for n in scaled.input if n != cast.output[0])]
        scale = next(n for n in product.input if n in tables)
        weights, zero, scale = (
            numpy_helper.to_array(tables[n]).astype(np.float32)
            for n in (node.input[1], node.input[3], scale)
        )
        name = node.input[1].removesuffix("_quantized") + "_float"
        graph.initializer.append(numpy_helper.from_array((weights - zero) * scale, name))
        added.append(helper.make_node("MatMul", [rounding.input[0], name], [scaled.output[0]]))
        gone.update(id(n) for n in (node, cast, scaled))
    nodes = [n for n in graph.node if id(n) not in gone] + added
    # The roundings and scale products now feed nothing
    while True:
        read = {name for n in nodes for name in n.input} | {o.name for o in graph.output}
        alive = [n for n in nodes if any(o in read for o in n.output)]
        if len(alive) == len(nodes):
            break
        nodes = alive
    for table in [t for t in graph.initializer if t.name not in read]:
        graph.initializer.remove(table)
    # A node must come after what it reads
    ready = {i.name for i in graph.input} | {t.name for t in graph.initializer} | {""}
    ordered = []
    while nodes:
        waiting = []
        for n in nodes:
            if all(name in ready for name in n.input):
                ordered.append(n)
                ready.update(n.output)
            else:
                waiting.append(n)
        assert len(waiting) < len(nodes), "the graph has a cycle"
        nodes = waiting
    del graph.node[:]
    graph.node.extend(ordered)
    onnx.checker.check_model(model)
    onnx.save(model, path)


if __name__ == "__main__":
    if "--float-matmuls" in sys.argv:
        float_matmuls(Path(sys.argv[1]) / SMALL)
    else:
        export(sys.argv[1], "--pooled" in sys.argv)
