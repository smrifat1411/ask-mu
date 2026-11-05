"""The model service: text in, prediction out.

It stores nothing and logs no message text. It listens on localhost only, because it
has no login of its own, and only the Next.js app should reach it.
Usage: uv run serve.py
"""

from contextlib import asynccontextmanager
from typing import Annotated

import uvicorn
from fastapi import FastAPI, Request
from pydantic import BaseModel, StringConstraints

from predict import load
from text import MAX_TEXT

HOST = "127.0.0.1"
PORT = 8100


class Message(BaseModel):
    text: Annotated[
        str, StringConstraints(strip_whitespace=True, min_length=1, max_length=MAX_TEXT)
    ]


@asynccontextmanager
async def lifespan(app):
    # Load before accepting traffic, and warm up so the first user does not pay for it.
    # A missing or mismatched model stops the start here, not on someone's first question.
    app.state.models = load()
    app.state.models.understand("warm up")
    yield


app = FastAPI(title="Ask MU models", lifespan=lifespan)


@app.get("/health")
def health(request: Request):
    run = request.app.state.models.run
    return {
        "status": "ok",
        "code_version": run["code_version"],
        "dataset_sha256": run["dataset_sha256"],
        "created": run["created"],
    }


# A plain def, not async def: prediction is CPU work, and FastAPI runs a plain def in a
# thread pool, so one prediction cannot hold up the health check.
@app.post("/understand")
def understand(message: Message, request: Request):
    return request.app.state.models.understand(message.text)


if __name__ == "__main__":
    uvicorn.run(app, host=HOST, port=PORT)
