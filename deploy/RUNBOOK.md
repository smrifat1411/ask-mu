# Ask MU runbook

How Ask MU runs on its server: deploy it, update it, back it up, restore it, and act on an alert. For using the app itself (roles, the review queue, sources), see the [admin guide](../docs/admin-guide.md).

Ask MU runs under [Coolify](https://coolify.io/docs) on one VPS and deploys from GitHub: a push to `main` runs CI, and Coolify's GitHub App builds and starts the new version. Nothing is copied to the server by hand.

**Server commands** run over SSH, in the folder where Coolify keeps the app: `/data/coolify/applications/<app id>/` (today `81o9a53gie2nqhre5vedpox8`). It holds the contents of `deploy/` and the `.env` Coolify writes from its settings, so `docker compose` works there as written below. Coolify rewrites the folder on every deploy: change files in Git, never there.

## What runs

```
Internet ──443──> Coolify's Traefik (certificate) ──> caddy ──/auth/v1, /rest/v1, /storage/v1──> api-gw ──> auth, rest, storage ──> db
                                                        └──── everything else ───────────────────> web ──> models
                  studio.<DOMAIN> ──> api-gw (dashboard login) ──> studio, meta          website, pages, telegram ──> db, models
                                                                                          monitor, backup
```

| Service | What it is | Restarts by itself |
|---|---|---|
| `caddy` | Sends the Supabase paths to the gateway and the rest to the app. Coolify's Traefik holds ports 80 and 443 and the certificate | yes |
| `web` | The Next.js app | yes |
| `models` | The model service. No login, so never published | yes |
| `db`, `auth`, `rest`, `storage`, `api-gw` | Supabase: Postgres, sign-in, the data API, file storage, the key-checking gateway | yes |
| `studio`, `meta` | The database dashboard, on its own domain behind the gateway's login | yes |
| `website` | Website notices, every 15 minutes (the admin changes it on Sources) | yes |
| `pages` | Daily check of the pages behind the knowledge base; also deletes chat logs older than a year | yes |
| `telegram` | The Telegram bot; starts only with `--profile telegram` | yes |
| `monitor` | Checks everything every 5 minutes and sends alerts; every 15 s it tells the database whether alerts are set up and sends a test alert an admin asked for | yes |
| `backup` | Daily backup at 03:00 Dhaka time | yes |
| `migrate` | Applies database migrations, then exits. Its image also carries the operator SQL scripts in `/sql` | runs on every deploy |
| `seed` | With `RUN_SEEDS=true`, adds the seed data every environment gets (the first admin, see Seeded accounts), then exits. Never touches an account that exists; nothing waits for it | runs on every deploy |

Data lives in Docker volumes named `askmu_db-data`, `askmu_storage` (uploaded files), `askmu_backups` and `askmu_caddy-data`. A redeploy keeps them. **`docker compose down -v` deletes them all, the database included. Never run it here.**

## How Coolify runs it

The Coolify application `ask-mu` (project "Ask MU", environment `production`):

| Setting | Value | Why |
|---|---|---|
| Source | GitHub App, `smrifat1411/ask-mu`, branch `main`, auto-deploy on push | CD from Git |
| Build pack | Docker Compose, base directory `/deploy`, file `/docker-compose.yaml` | Paths resolve as they do on the laptop |
| Compose deployment | **Raw (deploy file as-is)** | Coolify's normal mode adds every variable to every container; raw mode gives each service only what its `environment:` lists, so the collectors never see the superuser password |
| Preserve repository | on | Caddy, the gateway, the database and backup read files from `deploy/` at run time |
| Domains | none in Coolify | Raw mode routes by the Traefik labels in `docker-compose.yaml` (site on `caddy`, Studio on `api-gw`), with Let's Encrypt and a 301 from HTTP |
| Environment variables | every value from `.env.example`, made as in First install | Coolify writes them to `.env` for Compose |

- Never stop, restart or edit a container, network or volume that is not `askmu_*` or `askmu-*`, nor anything of Coolify's own.
- The domain needs an A record only. An AAAA record would bring IPv6 clients through Docker's proxy, where the client address can be lost and many people would share one chat limit.
- The model service is held to 2 CPUs. On this 4-vCPU server, 2 gave a chat p95 of 550 ms at 100 users.

## First install

Needs: a server with Coolify, a domain whose DNS A record points at it, and Coolify's GitHub App installed on the repository.

1. Make the secrets on your own computer, in an empty folder, never in the repository:
   ```bash
   cp <repo>/deploy/.env.example .env
   sh <repo>/deploy/supabase/utils/generate-keys.sh --update-env >/dev/null
   sh <repo>/deploy/supabase/utils/add-new-auth-keys.sh --update-env >/dev/null   # ends in an error about docker-compose.yml: expected here
   sed -i.bak "s|^COLLECTOR_DB_PASSWORD=.*|COLLECTOR_DB_PASSWORD=$(openssl rand -hex 24)|" .env
   rm -f .env.bak .env.old
   ```
   Then set `DOMAIN`, an empty `LOCAL_CA`, `HF_TOKEN` (a read-only Hugging Face token for the model repo), `AUTH_PASSWORD` or the Google settings, `RUN_SEEDS=true` (the first admin, see Seeded accounts), and the alert settings (below). Delete the `COMPOSE_FILE` line: it is the laptop's. Keep this file somewhere safe off the server: with new secrets, everyone has to sign in again and the gateway keys change.
2. Create the Coolify application with the settings in the table above, and paste the file into its Environment Variables (Developer view).
3. Deploy (or push to `main`). The first build of `web` takes several minutes.
4. On the server, load the knowledge base and take the first backup:
   ```bash
   docker compose run --rm website python content.py
   docker compose exec backup sh /scripts/backup.sh now
   ```
   Notices arrive by themselves within 15 minutes. Content rows start as drafts: nothing is public until an admin approves it.
5. The first admin needs no step: with `RUN_SEEDS=true` the deploy's `seed` job adds it from `apps/web/supabase/seed.production.sql` (Seeded accounts, below). Sign in at `/auth/sign-in` with the default password and change it.

   Other accounts, while sign-in is email and password: an admin adds them on `/home/admin/users` (**Add a user**), which shows the first password once, and gives a forgotten password a new one there too; no mail is ever sent. With Google, people sign in themselves and the admin approves them there: turning Google on also means `GOTRUE_DISABLE_SIGNUP: 'false'` in `docker-compose.yaml` (a Google first sign-in is a sign-up) and `AUTH_PASSWORD=false`, so no one can make a password account for themselves. `add-user.sh` is only the last resort, when no admin can sign in (Seeded accounts).
6. Check: `docker compose ps` shows every service `healthy` or `running` (and `migrate` exited 0), and `docker compose exec monitor python monitor.py --once` prints `ok` four times.

## Seeded accounts

`apps/web/supabase/seed.production.sql` holds the seed data every environment gets; `apps/web/supabase/seed.sql` holds local test users only and never reaches a server. The seed job runs the production file on each deploy while `RUN_SEEDS=true`. It adds what is missing and never touches an account that exists, so a password, role or approval changed later stays changed.

| Email | Default password | Role |
|---|---|---|
| `smrifat1411@gmail.com` | `pDx1NwI4fSMvzC` | admin, approved |

Change the default password after the first sign-in, in **Settings** under **Password**. An admin who forgets theirs gets a new one from another admin on Users, so keep two.

**Last resort, when no admin can sign in:** `sh add-user.sh <email> admin` over SSH, in the app folder, in a terminal of your own. It gives the account a new password, printed once, and makes it an admin (`set-role.sql`). Change the password in Settings straight after.

## Alerts

The monitor checks four things every 5 minutes, and sends a Telegram message when one fails two rounds in a row, and again when it recovers:

| Check | Fails when |
|---|---|
| site | `https://<DOMAIN>/api/healthcheck` does not answer, the certificate is bad, or the app cannot read the database |
| model service | `/health` on the model service does not answer |
| sources | A collector has had no success in its window (1 hour or two of its intervals, page check 26 hours). A paused source never counts |
| backups | No backup file is younger than 26 hours |

Set it up once:

1. Make a bot with @BotFather (or reuse the Telegram collector's bot) and put its token in `TELEGRAM_BOT_TOKEN`.
2. Send the bot any message from the admin's Telegram account, then open `https://api.telegram.org/bot<token>/getUpdates` and copy `"chat":{"id": ...}` into `ALERT_CHAT_ID`.
3. A server that is off cannot send anything. Make a free check at healthchecks.io (period 5 minutes, grace 10 minutes), put its ping URL in `HEARTBEAT_URL`, and set it to alert the same admin.
4. Save the three in Coolify's Environment Variables and redeploy; watch `docker compose logs -f monitor`. Within 15 seconds the admin's Sources page says Set up; press **Send a test alert** there to check the whole path.

### When an alert arrives

| Alert | First look | Usual fix |
|---|---|---|
| site failing | `docker compose ps`, `docker compose logs --tail 100 web caddy` | Redeploy in Coolify (restarts what stopped). A certificate error: Coolify's proxy logs, and check DNS still points here |
| model service failing | `docker compose logs --tail 100 models` | `docker compose restart models`. Out of memory shows as exit code 137: see Memory |
| sources | `/home/admin/sources` in the app shows the last error | The website changed or is down: wait, or fix the collector, then press **Fetch now** there. `docker compose logs --tail 100 website` |
| backups | `docker compose logs --tail 50 backup` | Disk full is the usual cause: `df -h`. Then `docker compose exec backup sh /scripts/backup.sh now` |
| heartbeat (from healthchecks.io) | Can you reach the server at all? | Reboot it from the provider's panel. Coolify and every service come back by themselves |

## Update to a new version

Push to `main` (through a pull request). CI runs the checks; Coolify deploys the commit. `migrate` applies any new migration before `web` and the collectors start: the deployment log in Coolify shows it, and `docker compose logs migrate` on the server.

**Roll back** (NFR-REC-04, within 30 minutes): `git revert` the release and push; Coolify deploys the result. A release whose migration changed data needs a restore instead (below), so take a backup before any release with a migration: `docker compose exec backup sh /scripts/backup.sh now`.

## New models

The trained models live in the private Hugging Face repo `smrifat1411/ask-mu-models`, not in Git. The model image downloads the revision pinned as `MODELS_REVISION` in `services/models/Dockerfile`, with the read-only `HF_TOKEN` as a build secret. After a retrain on the laptop, from `services/models`, with the write token:

```bash
HF_TOKEN=$(cat ~/.config/askmu/hf-token) uvx --from huggingface_hub==2.4.0 hf upload \
  smrifat1411/ask-mu-models generated . --commit-message "What changed" \
  --include run.json --include '*.joblib' --include embedder/model.int8.onnx \
  --include 'embedder/*.json' --include topics/model.int8.onnx \
  --include 'topics/*.json' --include 'banglish/*' --include vocabulary.json
```

Put the commit id it prints into `MODELS_REVISION`, commit, and push: CI runs, then Coolify builds the new image. Every revision stays on the Hub, so a rollback is the old id back in the Dockerfile.

If the embedder changed (`embedder/model.int8.onnx`), the stored content vectors came from the old one and no longer match the questions. Once the new image is running, give every row new vectors (in place, so search never goes empty), which also loads any new rows as drafts:

```bash
docker compose run --rm website python content.py --reembed
```

A rollback to an older embedder needs the same command after it. Taught questions (Questions, Taught) keep the old embedder's vectors: remove each and teach it again. There were none when the embedder last changed (2026-11-15).

Measure a model change on the VPS too, not only on the Mac. On the Mac's ARM, ONNX Runtime rounds int8 products in a way the server's x86 does not, so the same int8 file read differently on the two (`step-18-owner-asks.md`, "Float models"). Probe in a throwaway container from the image, never in the live one (Memory, below):

```bash
docker run --rm --network none --memory 2g --cpus 1 -w /app -v /var/tmp/probe:/probe \
  --entrypoint /app/.venv/bin/python askmu-models:latest /probe/probe.py
```

## Backups

- Daily at 03:00 Dhaka time into the `askmu_backups` volume, 14 days kept: `<time>.dump` (all data in `public`, `auth`, `storage`) and `<time>.files.tar.gz` (uploaded files).
- The schema is not in the backup: it is the migrations in Git. A backup restores onto the same version of the code that took it.
- List them: `docker compose exec backup ls -lh /backups`.
- Copy them off the server regularly. A backup on the same disk is lost with the disk. (Batch 10 sets up the automatic off-site copy.)

## Restore

Test it monthly (NFR-REC-03); it leaves the live stack alone:

```bash
sh restore-test.sh
```

It takes a backup now, restores it into a throwaway stack, compares every table's row count and the number of files with what the backup holds, prints `PASS` or `FAIL` and how long it took, and removes the throwaway stack. It compares with the backup rather than the live database because collectors and chat keep writing while it runs.

A real restore, after losing the database (RTO target: 4 hours). These are the steps `restore-test.sh` runs, on the live names:

1. Stop the application in Coolify (volumes stay).
2. Keep the broken database instead of deleting it blind, then remove it:
   ```bash
   docker run --rm -v askmu_db-data:/from -v "$PWD":/to alpine tar -czf /to/db-data-broken.tgz -C /from .
   docker volume rm askmu_db-data askmu_db-config
   ```
   On a new server, skip this step.
3. Start the database side, then the migrations:
   ```bash
   docker compose up -d --wait db auth rest storage api-gw
   docker compose run --rm migrate
   ```
4. Pick a backup (`docker run --rm -v askmu_backups:/b alpine ls /b`) and load it, giving its time without an extension:
   ```bash
   docker run --rm --network askmu_default -e PGPASSWORD="$(grep ^POSTGRES_PASSWORD= .env | cut -d= -f2)" \
     -v askmu_backups:/backups:ro -v askmu_storage:/storage -v "$PWD/restore.sh:/scripts/restore.sh:ro" \
     public.ecr.aws/supabase/postgres:17.6.1.139 sh /scripts/restore.sh /backups/<time>
   ```
5. Redeploy in Coolify, then `docker compose exec monitor python monitor.py --once`.

Sessions survive a restore only with the same secrets (the JWT secret signs them).

## Memory

The server has 16 GB, shared with Coolify. Each service has a memory cap in `docker-compose.yaml`, so one runaway service is stopped and restarted on its own instead of taking the database with it. `docker stats --no-stream` shows use against each cap. A service that keeps hitting its cap restarts with exit code 137 in `docker compose ps -a`.

## Secrets

- In Coolify's Environment Variables, which Coolify writes to the app folder's `.env` on each deploy. Never in Git. Keep the copy from First install off the server.
- Each container gets only the variables its `environment:` lists in `docker-compose.yaml` (raw mode). `HF_TOKEN` reaches only the model image's build, as a build secret.
- Rotating the database password or JWT secret logs everyone out: make new values as in First install, save them in Coolify, and redeploy.
- The collectors log in as `ask_mu_collector`, which can reach notices and sources only. `migrate` sets its password from `COLLECTOR_DB_PASSWORD` on every run.

## Sign-in limits

- No one can make an account for themselves: the auth service refuses sign-up and one-time codes (`GOTRUE_DISABLE_SIGNUP`); an admin's **Add a user** still works.
- Password sign-in: 30 a minute per address, on the site and the studio domain, by Traefik (`askmu-signin` labels on `caddy`). The 31st gets 429 until the minute passes. A university network behind one address shares that.
- Chat: 30 messages a minute per person or address, in the app.
- A new password: 8 characters at least, and the current one, also when the API is called directly.

## Ask MU on another website

The chat widget: a Doel button at the bottom right of another site that opens the chat in a panel. The site's IT adds one line before `</body>`:

```html
<script src="https://<Ask MU's domain>/assets/widget.js" defer></script>
```

- **Language:** it follows the page's `<html lang>`; `data-lang="bn"` on the tag makes it Bangla anyway. People can switch inside the panel.
- **Which sites may show it:** `EMBED_ORIGINS` on `web` in `docker-compose.yaml`, full origins separated by spaces (today `https://metrouni.edu.bd https://www.metrouni.edu.bd`). A site not listed gets the button, but the browser refuses to show the chat inside it. Change the list in Git and deploy; it is read when the server starts.
- **What the site's IT may need:** nothing while the site sends no Content-Security-Policy (metrouni.edu.bd sent none on 2026-11-13). If it adds one: `script-src` and `frame-src` must include Ask MU's domain. A `Cross-Origin-Embedder-Policy: require-corp` on the site would block the panel.
- **What it is:** the button and its styles live in a shadow root, so the site's CSS does not reach them; the chat is an iframe of `/embed` on Ask MU's domain, so the site cannot read the conversation and Ask MU cannot read the site. Nothing of the chat loads until the button is pressed.
- **Guests only:** a browser does not send Ask MU's sign-in cookie inside another site, so the panel is the guest chat. Its open-in-a-new-tab button and every link to a page of the app (Directory, Notices, Admission) open the full app in a new tab.
- **Limits:** the chat limit is per address, and a campus network behind one address shares it (30 a minute).

## Knowledge an admin adds

Account, Your tools, Add knowledge (`/home/admin/knowledge`, admins only). A PDF, a link or pasted text becomes one answer per part, in the language it is written in.

- **Links:** only `https://` pages on metrouni.edu.bd and public Telegram posts (`https://t.me/<channel>/<post>`). The `web` server fetches them itself, following redirects by hand so none leaves that list; it needs outbound HTTPS.
- **PDFs:** up to 10 MB, read by the `models` service (`/extract/pdf`, pdfminer.six). They go to the public `knowledge_files` bucket, because answers link to the file and page. A new version replaces the file; removing a source deletes it.
- **Caught, never loaded:** Bangla typed in Bijoy fonts (SutonnyMJ and the like; save it again in a Unicode font, or paste the text), scans (no text), damaged or locked files, pages with no text.
- **Review:** parts wait on Review, or are approved at once while automatic approval is on (App settings). A new version keeps the review of unchanged text; changed text goes back to draft and loses the other language written for it; a part that is gone is deleted. Everything is in the audit log (`knowledge.add`, `knowledge.version`, `knowledge.remove`, `content.remove`).
- **Search:** the vectors are made when the parts are sent. If the model service did not answer, the page says so and the next `content.py` run fills them. The daily page check skips uploaded rows: re-read a link from its source sheet instead.
- **Load:** reading a PDF is CPU work in the same process as chat. A long PDF takes seconds; upload when chat is quiet.

## Logs

`docker compose logs --tail 200 <service>` on the server, or the Logs tab in Coolify. Each service keeps at most 5 files of 10 MB. No log line carries a chat message or personal data (NFR-OPS-02, NFR-PRV-03).

## On a laptop

The same production file runs locally, plus `docker-compose.local.yaml` with only what differs there (Docker's "merge Compose files" pattern): Caddy holds ports 80 and 443 with its own certificate authority for `askmu.localhost`, and `LOCAL_CA` lets the containers trust it.

From `deploy/`: `cp .env.example .env`, make the secrets as in First install (keep the `COMPOSE_FILE` line, set `HF_TOKEN`), then `docker compose up -d --build`. Open https://askmu.localhost and accept the browser warning, or trust Caddy's root (`docker compose cp caddy:/data/caddy/pki/authorities/local/root.crt .`). Stop with `docker compose down`; `down -v` also deletes the data.
