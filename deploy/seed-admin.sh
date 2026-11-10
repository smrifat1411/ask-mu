#!/bin/sh
# The first admin, seeded by every deploy instead of made by hand (owner's word,
# 2026-11-11). ADMIN_EMAIL's account is made through the auth admin API when it is
# missing, its password follows ADMIN_PASSWORD, and it becomes an approved admin.
# When all of that already holds, nothing is written, so a redeploy leaves no trace.
# Without ADMIN_PASSWORD (Google sign-in) it only gives the role, once the account
# exists. Without ADMIN_EMAIL there is nothing to do.
set -eu
export PGHOST=db PGUSER=postgres PGDATABASE=postgres
run() { psql --quiet --no-psqlrc -v ON_ERROR_STOP=1 -tA "$@"; }

[ -n "${ADMIN_EMAIL:-}" ] || { echo "No ADMIN_EMAIL: no admin to seed"; exit 0; }
email=$(printf %s "$ADMIN_EMAIL" | tr 'A-Z' 'a-z')

if [ -n "${ADMIN_PASSWORD:-}" ]; then
  # missing, same (confirmed and the password matches), or the id of an account to update
  state=$(run -v email="$email" -v password="$ADMIN_PASSWORD" <<'SQL'
select case
  when u.id is null then 'missing'
  when u.email_confirmed_at is not null
    and u.encrypted_password = extensions.crypt(:'password', u.encrypted_password) then 'same'
  else u.id::text end
from (select :'email' as email) e left join auth.users u on u.email = e.email;
SQL
)
  if [ "$state" != same ]; then
    # psql builds the JSON, so any character in the password is escaped correctly
    body=$(run -v email="$email" -v password="$ADMIN_PASSWORD" <<'SQL'
select json_build_object('email', :'email', 'password', :'password', 'email_confirm', true);
SQL
)
    if [ "$state" = missing ]; then method=POST path=; else method=PUT path=/$state; fi
    code=$(printf %s "$body" | curl -sS -o /tmp/auth-answer -w '%{http_code}' -X "$method" \
      "http://api-gw:8000/auth/v1/admin/users$path" \
      -H "apikey: $SUPABASE_SECRET_KEY" -H "Authorization: Bearer $SUPABASE_SECRET_KEY" \
      -H 'Content-Type: application/json' --data-binary @-)
    case "$code" in
      2??) [ "$method" = POST ] && echo "Admin account made: $email" || echo "Admin password updated: $email" ;;
      *) echo "Auth refused the admin account ($code): $(cat /tmp/auth-answer)" >&2; exit 1 ;;
    esac
  fi
fi

# set-role.sql changes nothing (and audits nothing) when the role already holds
run -v email="$email" -v role=admin -f /sql/set-role.sql >/dev/null
profile=$(run -v email="$email" <<'SQL'
select p.role || ', ' || p.status from public.ask_mu_profiles p
join public.accounts a on a.id = p.account_id where a.email = :'email';
SQL
)
if [ -n "$profile" ]; then
  echo "Admin ready: $email ($profile)"
else
  echo "No account for $email yet: the role is given on the first deploy after its first sign-in"
fi
