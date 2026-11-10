#!/bin/sh
# Applies apps/web/supabase/migrations in name order, each once, in its own transaction,
# and records it in the table the Supabase CLI uses. Then gives the collectors their login.
set -eu
export PGHOST=db PGUSER=postgres PGDATABASE=postgres
run() { psql --quiet --no-psqlrc -v ON_ERROR_STOP=1 "$@"; }

run <<'SQL'
create schema if not exists supabase_migrations;
create table if not exists supabase_migrations.schema_migrations (
  version text primary key, statements text[], name text
);
SQL

for file in /migrations/*.sql; do
  name=$(basename "$file" .sql)
  version=${name%%_*}
  if [ -n "$(run -tAc "select 1 from supabase_migrations.schema_migrations where version = '$version'")" ]; then
    continue
  fi
  echo "Applying $name"
  run --single-transaction -f "$file" \
    -c "insert into supabase_migrations.schema_migrations (version, name) values ('$version', '${name#*_}')"
done

echo "alter role ask_mu_collector login password :'password';" |
  run -v password="$COLLECTOR_DB_PASSWORD"
echo "Migrations up to date"
