# Ask MU runbook

How to run Ask MU on one server: start it, update it, back it up, restore it, and act on an alert. For using the app itself (roles, the review queue, sources), see the [admin guide](../docs/admin-guide.md).

Every command runs on the server, from this folder (`deploy/`), unless it says otherwise.

## What runs

```
Internet ──443──> caddy ──/auth/v1, /rest/v1, /storage/v1──> api-gw ──> auth, rest, storage ──> db
                    └──── everything else ───────────────────> web ──> models
                                                                website, pages, telegram ──> db, models
                                                                monitor, backup
```

| Service | What it is | Restarts by itself |
|---|---|---|
| `caddy` | HTTPS and the only open ports, 80 and 443. Gets and renews the certificate | yes |
| `web` | The Next.js app | yes |
| `models` | The model service. No login, so never published | yes |
| `db`, `auth`, `rest`, `storage`, `api-gw` | Supabase: Postgres, sign-in, the data API, file storage, the key-checking gateway | yes |
| `website` | Website notices, every 15 minutes | yes |
| `pages` | Daily check of the pages behind the knowledge base; also deletes chat logs older than a year | yes |
| `telegram` | The Telegram bot; starts only with `--profile telegram` | yes |
| `monitor` | Checks everything every 5 minutes and sends alerts | yes |
| `backup` | Daily backup at 03:00 Dhaka time | yes |
| `migrate` | Applies database migrations, then exits | runs on every `up` |

Data lives in Docker volumes named `askmu_db-data`, `askmu_storage` (uploaded files), `askmu_backups` and `askmu_caddy-data` (certificates). `docker compose down` keeps them. **`docker compose down -v` deletes them all, the database included. Never run it here.**

## First install

Needs: a Linux server with Docker and the Compose plugin, at least 4 GB of memory, ports 80 and 443 open (or Coolify's Traefik on them, below), and a domain whose DNS A record points at the server.

1. Copy the repository to the server. The trained models are not in it: the model image downloads them while it builds (New models, below), so `.env` needs `HF_TOKEN`.
2. Make the settings file and its secrets:
   ```bash
   cp .env.example .env
   sh supabase/utils/generate-keys.sh --update-env
   sh supabase/utils/add-new-auth-keys.sh --update-env   # ends with a warning about realtime and functions: expected
   sed -i "s|^COLLECTOR_DB_PASSWORD=.*|COLLECTOR_DB_PASSWORD=$(openssl rand -hex 24)|" .env
   rm -f .env.old docker-compose.yml.old
   chmod 600 .env
   ```
3. Edit `.env`: set `DOMAIN`, empty `LOCAL_CA`, set `GOOGLE_ENABLED=true` with the Google client, and the alert settings (below).
4. Start everything: `docker compose up -d --build`. The first build of `web` takes several minutes.
5. Load the knowledge base and take the first backup:
   ```bash
   docker compose run --rm website python content.py
   docker compose exec backup sh /scripts/backup.sh now
   ```
   Notices arrive by themselves within 15 minutes. Content rows start as drafts: nothing is public until an admin approves it.
6. Without Google yet (`AUTH_PASSWORD=true` in `.env`): in a terminal of your own, `sh add-user.sh you@example.com admin` makes your account, makes it admin and prints its password once. Other accounts: `sh add-user.sh their@email`, then approve them on `/home/admin/users`. The same command gives a forgotten password a new one; no mail is ever sent. Skip the rest of this step.

   With Google: sign in with Google once, then make yourself admin:
   ```bash
   docker compose exec -T db psql -U postgres -v email=you@gmail.com -v role=admin < ../apps/web/supabase/scripts/set-role.sql
   ```
   `INSERT 0 1` means done. After that, roles are given on `/home/admin/users`.
7. Check: `docker compose ps` shows every service `healthy` or `running`, and `docker compose run --rm monitor python monitor.py --once` prints `ok` four times.

The `.env` file holds every secret. Keep a copy somewhere safe off the server: with a new one, everyone has to sign in again and the gateway keys change.

## Behind Coolify (the current VPS)

The VPS also runs other apps under Coolify, and Coolify's Traefik holds ports 80 and 443. `compose.vps.yml` puts Caddy behind it: Caddy publishes no port, joins the `coolify` network, and Traefik routes the domain to it and gets the certificate. Set `COMPOSE_FILE=docker-compose.yml:compose.vps.yml` in `.env` and every command here works unchanged.

- Never stop, restart or edit a container, network or volume that is not `askmu_*` or `askmu-*`: the other apps are live.
- The domain needs an A record only. An AAAA record would bring IPv6 clients through Docker's proxy, where the client address can be lost and many people would share one chat limit.
- The model service is held to 2 CPUs so the other apps keep theirs.

## Alerts

The monitor checks four things every 5 minutes, and sends a Telegram message when one fails two rounds in a row, and again when it recovers:

| Check | Fails when |
|---|---|
| site | `https://<DOMAIN>/api/healthcheck` does not answer, the certificate is bad, or the app cannot read the database |
| model service | `/health` on the model service does not answer |
| sources | A collector has had no success in its window (website 1 hour, page check 26 hours) |
| backups | No backup file is younger than 26 hours |

Set it up once:

1. Make a bot with @BotFather (or reuse the Telegram collector's bot) and put its token in `TELEGRAM_BOT_TOKEN`.
2. Send the bot any message from the admin's Telegram account, then open `https://api.telegram.org/bot<token>/getUpdates` and copy `"chat":{"id": ...}` into `ALERT_CHAT_ID`.
3. A server that is off cannot send anything. Make a free check at healthchecks.io (period 5 minutes, grace 10 minutes), put its ping URL in `HEARTBEAT_URL`, and set it to alert the same admin.
4. `docker compose up -d monitor`, and watch `docker compose logs -f monitor`.

### When an alert arrives

| Alert | First look | Usual fix |
|---|---|---|
| site failing | `docker compose ps`, `docker compose logs --tail 100 web caddy` | `docker compose up -d` (restarts what stopped). A certificate error: `docker compose logs caddy`, check DNS still points here |
| model service failing | `docker compose logs --tail 100 models` | `docker compose restart models`. Out of memory shows as exit code 137: see Memory |
| sources | `/home/admin/sources` in the app shows the last error | The website changed or is down: wait, or fix the collector. `docker compose logs --tail 100 website` |
| backups | `docker compose logs --tail 50 backup` | Disk full is the usual cause: `df -h`. Then `docker compose exec backup sh /scripts/backup.sh now` |
| heartbeat (from healthchecks.io) | Can you reach the server at all? | Reboot it from the provider's panel. Every service comes back by itself |

## Update to a new version

```bash
git pull
docker compose up -d --build
```

`migrate` applies any new migration before `web` and the collectors start. Watch `docker compose logs migrate`.

**Roll back** (NFR-REC-04, within 30 minutes): `git checkout <previous tag>` and `docker compose up -d --build`. A release whose migration changed data needs a restore instead (below), so take a backup before any release with a migration: `docker compose exec backup sh /scripts/backup.sh now`.

## New models

The trained models live in the private Hugging Face repo `smrifat1411/ask-mu-models`, not in Git. The model image downloads the revision pinned as `MODELS_REVISION` in `services/models/Dockerfile`, with the read-only `HF_TOKEN` as a build secret. After a retrain on the laptop, from `services/models`, with the write token:

```bash
HF_TOKEN=$(cat ~/.config/askmu/hf-token) uvx --from huggingface_hub==2.4.0 hf upload \
  smrifat1411/ask-mu-models generated . --commit-message "What changed" \
  --include run.json --include '*.joblib' --include embedder/model.int8.onnx \
  --include 'embedder/*.json' --include topics/model.int8.onnx \
  --include 'topics/*.json' --include 'banglish/*'
```

Put the commit id it prints into `MODELS_REVISION`, commit, and push: CI runs, then Coolify builds the new image. Every revision stays on the Hub, so a rollback is the old id back in the Dockerfile.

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

1. Stop everything: `docker compose down` (volumes stay).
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
5. `docker compose up -d`, then `docker compose run --rm monitor python monitor.py --once`.

Sessions survive a restore only with the same `.env` (the JWT secret signs them).

## Memory

The server has 4 GB. Each service has a memory cap in `docker-compose.yml`, so one runaway service is stopped and restarted on its own instead of taking the database with it. `docker stats --no-stream` shows use against each cap. A service that keeps hitting its cap restarts with exit code 137 in `docker compose ps -a`.

## Secrets

- All in `.env`, mode 600, never in Git (`.gitignore` covers it).
- Rotating the database password or JWT secret logs everyone out and needs every service restarted: run the two scripts again on a copy, compare, then `docker compose up -d`.
- The collectors log in as `ask_mu_collector`, which can reach notices and sources only. `migrate` sets its password from `COLLECTOR_DB_PASSWORD` on every run.

## Logs

`docker compose logs --tail 200 <service>`. Each service keeps at most 5 files of 10 MB. No log line carries a chat message or personal data (NFR-OPS-02, NFR-PRV-03).

## On a laptop

The same stack runs locally with `DOMAIN=askmu.localhost`: Caddy then uses its own certificate authority, and `LOCAL_CA` lets the containers trust it. Open https://askmu.localhost and accept the browser warning, or trust Caddy's root (`docker compose cp caddy:/data/caddy/pki/authorities/local/root.crt .`).
