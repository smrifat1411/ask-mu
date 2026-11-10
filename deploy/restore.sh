#!/bin/sh
# Loads a backup into a database that has just had every migration applied and nothing
# else: `sh /scripts/restore.sh /backups/<stamp>` (no extension). Runs in the backup
# image, with the target's file store mounted read-write at /storage.
#
# The migrations seed some rows (sources, the notice files bucket), and the dump holds
# them too, so the seeded copies go first. Triggers stay off while loading, so nothing
# fires twice: no new accounts from restored users, no audit rows for restored content.
set -eu
export PGHOST=db PGUSER=supabase_admin PGDATABASE=postgres
backup=$1

psql --quiet --no-psqlrc -v ON_ERROR_STOP=1 <<'SQL'
do $$
declare t text;
begin
  for t in
    select format('%I.%I', schemaname, tablename) from pg_tables
    where schemaname = 'public' or (schemaname = 'storage' and tablename in ('buckets', 'objects'))
  loop
    execute 'truncate ' || t || ' cascade';
  end loop;
end;
$$;
SQL

pg_restore --data-only --disable-triggers --single-transaction --exit-on-error \
  --dbname=postgres "$backup.dump"
tar -xzf "$backup.files.tar.gz" -C /storage
echo "Restored $(basename "$backup")"
