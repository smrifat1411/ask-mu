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

Public and signed-in screens share one layout at `apps/web/app/[locale]/(app)`. The colours are tokens in `apps/web/styles/theme.css`.

## Tests

```bash
pnpm run supabase:web:test         # database tests
pnpm typecheck
cd apps/e2e && PLAYWRIGHT_BASE_URL=http://localhost:3100 \
  pnpm exec playwright test --workers=1 --project=chromium
```

A production build needs `NEXT_PUBLIC_SITE_URL` set to an `https://` address. It fails on purpose otherwise. To check the build locally, use `pnpm --filter web build:test`.
