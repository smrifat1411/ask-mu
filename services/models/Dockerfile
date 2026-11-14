# The model service: onnxruntime and scikit-learn only. Training stays on the laptop.

# The trained models live in a private Hugging Face repo, not in Git (two files are over
# GitHub's 100 MB limit). This stage downloads one pinned revision; a retrain uploads a
# new one and changes MODELS_REVISION (RUNBOOK.md, New models). The token is a build
# secret, so it is in no layer and no image setting, and an unchanged revision is a
# cached layer: deploys without a model change download nothing.
FROM python:3.13-slim AS models
COPY --from=ghcr.io/astral-sh/uv:0.11.26 /uv /uvx /bin/
ARG MODELS_REPO=smrifat1411/ask-mu-models
ARG MODELS_REVISION=0f0e63c183106051a3854b4ded570c2e4d6d2a67
RUN --mount=type=secret,id=hf_token,required=true \
    HF_TOKEN="$(cat /run/secrets/hf_token)" \
    uvx --from huggingface_hub==2.4.0 hf download "$MODELS_REPO" \
      --revision "$MODELS_REVISION" --local-dir /models --exclude .gitattributes

FROM python:3.13-slim
COPY --from=ghcr.io/astral-sh/uv:0.11.26 /uv /bin/uv

ENV UV_COMPILE_BYTECODE=1 UV_LINK_MODE=copy UV_PYTHON_DOWNLOADS=never \
    PATH=/app/.venv/bin:$PATH MODEL_HOST=0.0.0.0
WORKDIR /app

COPY pyproject.toml uv.lock ./
RUN uv sync --locked --no-dev --no-install-project

# .dockerignore lets in only the code serve.py loads
COPY . .
COPY --from=models /models/ generated/
RUN useradd --system --no-create-home app
USER app

EXPOSE 8100
HEALTHCHECK --interval=30s --timeout=5s --start-period=60s \
  CMD python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8100/health', timeout=4)"
CMD ["python", "serve.py"]
