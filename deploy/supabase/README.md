# Supabase files

Copied unchanged from the official self-host setup, `supabase/supabase` at commit
`c8aad267cb8a7f6d87525ec913a9011e4ac60f4f` (2026-11-10), folder `docker/`:

| Here | There |
|---|---|
| `envoy/*` | `volumes/api/envoy/*`: the API gateway and its key checks |
| `db/webhooks.sql`, `db/roles.sql`, `db/jwt.sql` | `volumes/db/`: the functions role, role passwords and the token lifetime, run once on an empty database |
| `utils/generate-keys.sh`, `utils/add-new-auth-keys.sh` | `utils/`: write fresh secrets into `../.env` |

They are security code, so they are not edited here. To update, copy the new versions
from the same paths and move the image tags in `../docker-compose.yaml` with them.
The gateway still lists routes for studio, realtime, functions and meta; those services
do not run, so the routes answer 503.
