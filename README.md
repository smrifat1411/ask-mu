# Ask MU

One place for Metropolitan University, Sylhet: notices from every channel, with more sections on the way. Guests can use it without an account. Students, Class Reps, teachers and office staff sign in for more.

## Run it locally

```bash
pnpm install
pnpm run supabase:web:start        # local database, needs Docker
PORT=3100 pnpm --filter web dev    # http://localhost:3100
```

Local email links go to port 3100, so keep that port. Read test emails at http://localhost:54324.

## Project layout

| Path | What it holds |
|---|---|
| `apps/web` | The Next.js app, and the database in `apps/web/supabase` |
| `apps/e2e` | Browser tests |
| `packages` | Shared code: UI, auth, accounts, Supabase clients, email |
| `services/collectors` | Python jobs that bring notices in: the website and Telegram |

Public and signed-in screens share one layout at `apps/web/app/[locale]/(app)`. The colours are tokens in `apps/web/styles/theme.css`.

## Collect notices

Needs [uv](https://docs.astral.sh/uv/). Run from `services/collectors`.

```bash
uv run website.py                              # one run
uv run website.py --every 900                  # every 15 minutes, until stopped
uv run website.py --from-dir DIR               # restore saved pages after a database reset
TELEGRAM_BOT_TOKEN=... uv run telegram.py      # the Telegram bot
```

To connect a Telegram channel, make the bot an admin of it, then run `apps/web/supabase/scripts/add-telegram-channel.sql`. The usage is at the top of that file. Posts from a channel that is not connected are ignored.

Locally the collectors use the `postgres` login. In production, give `ask_mu_collector` a login and point `DATABASE_URL` at it. That role can reach notices and nothing else.

## Tests

```bash
pnpm run supabase:web:test         # database tests
(cd services/collectors && uv run python -m unittest)
pnpm typecheck
cd apps/e2e && PLAYWRIGHT_BASE_URL=http://localhost:3100 \
  pnpm exec playwright test --workers=1 --project=chromium
```

A production build needs `NEXT_PUBLIC_SITE_URL` set to an `https://` address. It fails on purpose otherwise. To check the build locally, use `pnpm --filter web build:test`.
