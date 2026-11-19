"""The model service: text in, prediction out.

It stores nothing and logs no message text. It listens on localhost only, because it
has no login of its own, and only the Next.js app should reach it.
Usage: uv run serve.py
"""

import asyncio
import os
import time
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Annotated, Literal

import numpy as np
import uvicorn
from fastapi import FastAPI, HTTPException, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import HTMLResponse, JSONResponse
from pydantic import BaseModel, Field, StringConstraints
from starlette.concurrency import run_in_threadpool

from extract import read_html, read_pdf
from knowledge import TOP, load_pages
from lines import follows_on, pick
from predict import load
from text import MAX_TEXT

# A container sets 0.0.0.0 on its private network; the port is never published
HOST = os.environ.get("MODEL_HOST", "127.0.0.1")
PORT = 8100
MAX_TITLE = 300
MAX_BODY = 8000
MAX_CANDIDATES = 200
MAX_PASSAGE = 4000
MAX_PDF = 10 * 1024 * 1024  # the knowledge_files bucket's limit
MAX_HTML = 2 * 1024 * 1024
WARM_EVERY_SECONDS = 60
SLOW_WARM_SECONDS = 1
HERE = Path(__file__).parent


class Message(BaseModel):
    text: Annotated[
        str, StringConstraints(strip_whitespace=True, min_length=1, max_length=MAX_TEXT)
    ]


Title = Annotated[
    str, StringConstraints(strip_whitespace=True, min_length=1, max_length=MAX_TITLE)
]
Body = Annotated[str, StringConstraints(max_length=MAX_BODY)]
Category = Literal[
    "class_change", "exam", "result", "holiday", "admission", "payment", "event", "general"
]


class Notice(BaseModel):
    title: Title
    body: Body | None = None
    category: Category | None = None  # set when the source itself states it


class Candidate(BaseModel):
    id: Annotated[str, StringConstraints(max_length=64)]
    title: Title
    body: Body | None = None


class DuplicateCheck(BaseModel):
    notice: Notice
    candidates: Annotated[list[Candidate], Field(min_length=1, max_length=MAX_CANDIDATES)]


class EmbedRequest(BaseModel):
    text: Annotated[
        str, StringConstraints(strip_whitespace=True, min_length=1, max_length=MAX_PASSAGE)
    ]
    kind: Literal["query", "passage"]


class BanglaText(BaseModel):
    # Not stripped: the line breaks of an answer are part of it
    text: Annotated[str, StringConstraints(min_length=1, max_length=MAX_PASSAGE)]


class Answer(BaseModel):
    """An answer's text as shown, then the same answer in its other styles (Batch 19d)."""

    question: Annotated[
        str, StringConstraints(strip_whitespace=True, min_length=1, max_length=MAX_TEXT)
    ]
    # Not stripped, as in BanglaText: the line breaks are what is read
    texts: Annotated[
        list[Annotated[str, StringConstraints(min_length=1, max_length=MAX_PASSAGE)]],
        Field(min_length=1, max_length=3),
    ]


class Page(BaseModel):
    html: Annotated[str, StringConstraints(min_length=1, max_length=MAX_HTML)]
    telegram: bool = False


def warm(models):
    """Run what a chat question runs, and say when it was slow."""
    started = time.monotonic()
    models.understand("warm up")
    models.embed("warm up", "query")
    took = time.monotonic() - started
    if took > SLOW_WARM_SECONDS:
        print(f"warm up took {took:.1f} s", flush=True)


async def keep_warm(models):
    # After hours with no question, the first one on the VPS missed both 2 s tries
    # (4 of 4, 2026-11-16 to 19) while the memory stayed resident; asking every minute
    # keeps it fast
    while True:
        await asyncio.sleep(WARM_EVERY_SECONDS)
        try:
            await asyncio.to_thread(warm, models)
        except Exception as error:  # a failed warm up must not end the loop
            print(f"warm up failed: {type(error).__name__}", flush=True)


@asynccontextmanager
async def lifespan(app):
    # Load before accepting traffic, and warm up so the first user does not pay for it.
    # A missing or mismatched model stops the start here, not on someone's first question.
    app.state.models = load()
    app.state.models.understand("warm up")
    if app.state.models.banglish:
        app.state.models.to_banglish("বাংলা")
    warming = asyncio.create_task(keep_warm(app.state.models))
    yield
    warming.cancel()


app = FastAPI(title="Ask MU models", lifespan=lifespan)


@app.exception_handler(RequestValidationError)
def refuse(request, error):
    """The default reply repeats the input, and message text goes no further than needed."""
    return JSONResponse({"detail": "invalid request"}, status_code=422)


@app.get("/health")
def health(request: Request):
    models = request.app.state.models
    run = models.topics.meta if models.topics else models.run
    return {
        "status": "ok",
        "question_model": "transformer + tfidf" if models.topics else "tfidf",
        "banglish": models.banglish is not None,
        "code_version": run["code_version"],
        "dataset_sha256": run["dataset_sha256"],
        "created": run["created"],
    }


# A plain def, not async def: prediction is CPU work, and FastAPI runs a plain def in a
# thread pool, so one prediction cannot hold up the health check.
@app.post("/understand")
def understand(message: Message, request: Request):
    return request.app.state.models.understand(message.text)


@app.post("/notice")
def notice(item: Notice, request: Request):
    return request.app.state.models.read_notice(item.title, item.body, item.category)


@app.post("/duplicate")
def duplicate(check: DuplicateCheck, request: Request):
    return request.app.state.models.same_notice(
        check.notice.model_dump(), [c.model_dump() for c in check.candidates]
    )


@app.post("/embed")
def embed(item: EmbedRequest, request: Request):
    return {"vector": request.app.state.models.embed(item.text, item.kind)}


@app.post("/banglish")
def banglish(item: BanglaText, request: Request):
    models = request.app.state.models
    if not models.banglish:
        raise HTTPException(status_code=503, detail="banglish model not loaded")
    return {"text": models.to_banglish(item.text)}


# The lines of an answer to show first, and whether a message that found nothing alone
# follows on from it ("urgent hole?" after the transcript answer). Words only, no model:
# measure_lines.py found the embedder could not tell one line of a row from another.
@app.post("/lines")
def answer_lines(answer: Answer):
    return {
        "lines": pick(answer.question, answer.texts),
        "follows": follows_on(answer.question, answer.texts),
    }


# The admin's uploads (Batch 19b): parts to review, or what was caught instead
@app.post("/extract/pdf")
async def extract_pdf(request: Request):
    if int(request.headers.get("content-length") or 0) > MAX_PDF:
        raise HTTPException(status_code=413, detail="file too large")
    data = await request.body()
    if not data or len(data) > MAX_PDF:
        raise HTTPException(status_code=422, detail="invalid request")
    return await run_in_threadpool(read_pdf, data)


@app.post("/extract/html")
def extract_html(page: Page):
    return read_html(page.html, page.telegram)


def page_index(app):
    """NOTE: for the try page only. Batch 7 stores vectors with the approved content."""
    if not hasattr(app.state, "pages"):
        pages = load_pages()
        vectors = [app.state.models.embed(p["passage"], "passage") for p in pages]
        app.state.pages = pages, np.array(vectors)
    return app.state.pages


@app.post("/search")
def search(message: Message, request: Request):
    pages, vectors = page_index(request.app)
    scores = vectors @ np.array(request.app.state.models.embed(message.text, "query"))
    return {
        "pages": [
            {
                "name": pages[i]["slug"].rsplit("/", 1)[-1].replace("-", " ").title(),
                "url": f"https://metrouni.edu.bd/sites/{pages[i]['slug']}",
                "opening": pages[i]["text"][:180],
                "score": round(float(scores[i]), 4),
            }
            for i in scores.argsort()[::-1][:TOP]
        ]
    }


@app.get("/try", response_class=HTMLResponse)
def try_page():
    return (HERE / "try.html").read_text("utf-8")


if __name__ == "__main__":
    uvicorn.run(app, host=HOST, port=PORT)
