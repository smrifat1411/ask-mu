# Ask MU

One place for Metropolitan University, Sylhet: notices from every channel, with more sections on the way. Guests can use it without an account. Students, Class Reps, teachers and office staff sign in for more.

## Run it locally

```bash
pnpm install
pnpm run supabase:web:start        # local database, needs Docker
PORT=3100 pnpm --filter web dev    # http://localhost:3100
```

This starts 5 containers: database, auth, API gateway, REST API and file storage. Keep port 3100, because local sign-in redirects there. Stop them when you finish, or they keep using memory and Docker starts them again after a restart:

```bash
pnpm run supabase:web:stop
```

Training and the model service need no containers.

## Project layout

| Path | What it holds |
|---|---|
| `apps/web` | The Next.js app, and the database in `apps/web/supabase` |
| `apps/e2e` | Browser tests |
| `packages` | Shared code: UI, auth, accounts, Supabase clients |
| `services/collectors` | Python jobs that bring notices in: the website and Telegram |
| `services/models` | The trained models and the local service that serves them |

Public and signed-in screens share one layout at `apps/web/app/[locale]/(app)`. The colours are tokens in `apps/web/styles/theme.css`.

## Collect notices

Needs [uv](https://docs.astral.sh/uv/). Run from `services/collectors`.

```bash
uv run website.py                              # one run
uv run website.py --loop                       # when due or asked (admin, Sources), until stopped
uv run website.py --from-dir DIR               # restore saved pages after a database reset
TELEGRAM_BOT_TOKEN=... uv run telegram.py      # the Telegram bot
```

Sources are rows an admin adds on the Sources page (Batch 24): a metrouni.edu.bd announcement listing, or a Telegram channel by @username or chat ID (make the bot an admin of the channel first). Each is tested before it is saved. Posts from a channel that is not connected are ignored.

Locally the collectors use the `postgres` login. In production, give `ask_mu_collector` a login and point `DATABASE_URL` at it. That role can reach notices and nothing else.

## Train and serve the models

Needs [uv](https://docs.astral.sh/uv/). Run from `services/models`. The trained files are not in Git, so run the training commands once, in this order. Training needs a GPU or plenty of patience, and serving needs neither.

```bash
uv run generate.py                        # templates to the synthetic dataset
uv run train.py                           # TF-IDF and language models, writes generated/run.json
uv run --group train train_knowledge.py   # the embedder, for knowledge search and notices
uv run train_notices.py --ship            # needs generated/notices.csv, see the top of that file
uv run train_duplicates.py
uv run --group train finetune.py --base google/muril-base-cased \
  --freeze-embeddings --lr 1e-4 --epochs 6 --ship   # the question network
uv run serve.py                           # http://127.0.0.1:8100, localhost only
```

The question model is the network averaged with TF-IDF. Run `finetune.py --ship` again after `train.py` changes anything, because the threshold was measured on that average. A new embedder needs `train_notices.py --ship` again. The service refuses to start on most mismatches.

```bash
curl -X POST http://127.0.0.1:8100/understand \
  -H 'content-type: application/json' -d '{"text": "your message"}'
```

The answer holds `language`, `topic`, `confidence` and `confident`. `GET /health` shows which model is running. The service stores nothing and logs no message text. It has no login, so never expose it beyond localhost.

Only scores on the real test set count. `test_questions.csv` is that set, and people writing it must not read `templates.txt` first.

```bash
uv run evaluate.py --check    # checks the sheet, shows no scores
uv run evaluate.py --lock     # locks it once finished
uv run train.py               # a model must be trained after the lock
uv run --group train finetune.py --base google/muril-base-cased \
  --freeze-embeddings --lr 1e-4 --epochs 6 --ship
uv run evaluate.py            # scores, baselines and targets
```

`uv run evaluate.py --stand-in` scores `standin_questions.csv`, a rough check from the template author. It gives no target verdicts and never replaces the real test set.

Model cards and the dataset sheet are in `services/models/cards`.

## Tests

```bash
pnpm run supabase:web:test         # database tests
(cd services/collectors && uv run python -m unittest)
(cd services/models && uv run python -m unittest)
pnpm typecheck
cd apps/e2e && PLAYWRIGHT_BASE_URL=http://localhost:3100 \
  pnpm exec playwright test --workers=1 --project=chromium
```

A production build needs `NEXT_PUBLIC_SITE_URL` set to an `https://` address. It fails on purpose otherwise. To check the build locally, use `pnpm --filter web build:test`.
