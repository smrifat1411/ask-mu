#!/bin/sh
# Last resort, when no admin can sign in. Day to day an admin adds accounts and gives
# new passwords on /home/admin/users (RUNBOOK.md, Seeded accounts).
#   sh add-user.sh EMAIL          a new account, or a new password for an existing one
#   sh add-user.sh EMAIL admin    the same, and sets the role (set-role.sql)
# Prints a new random password once: change it in Settings straight after. Run it in a
# terminal of your own, so the password is not left in a chat or a log.
set -eu
cd "$(dirname "$0")"
email=${1:?usage: sh add-user.sh EMAIL [role]}
role=${2:-}
password=$(openssl rand -base64 18 | tr -d '/+=')

id=$(docker compose exec -T db psql -U postgres -tA -v email="$email" <<'SQL'
select id from auth.users where email = lower(:'email');
SQL
)

# The auth admin API, reached inside the stack with the secret key, as the app does
docker compose exec -T -e EMAIL="$email" -e PASSWORD="$password" -e ID="$id" web node -e '
const key = process.env.SUPABASE_SECRET_KEY;
const id = process.env.ID;
fetch("http://api-gw:8000/auth/v1/admin/users" + (id ? "/" + id : ""), {
  method: id ? "PUT" : "POST",
  headers: { apikey: key, Authorization: "Bearer " + key, "Content-Type": "application/json" },
  body: JSON.stringify({ email: process.env.EMAIL, password: process.env.PASSWORD, email_confirm: true }),
}).then(async (r) => {
  if (!r.ok) { console.error("auth refused:", r.status, await r.text()); process.exit(1); }
});'

# set-role.sql ships in the migrate image (/sql), so this works where only deploy/ is
if [ -n "$role" ]; then
  docker compose run --rm -T --no-deps --entrypoint psql migrate -h db -U postgres \
    -v email="$email" -v role="$role" -f /sql/set-role.sql
fi

if [ -n "$id" ]; then echo "New password for $email: $password"; else echo "Account $email, password: $password"; fi
