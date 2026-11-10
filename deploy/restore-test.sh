#!/bin/sh
# Tested restore (NFR-REC-03), before release and then monthly: sh restore-test.sh
# Takes a backup now, restores it into a throwaway stack beside the live one, compares
# every table's row count and the number of stored files with what the backup holds, and
# prints how long the restore took. The throwaway stack and its volumes are removed at
# the end. It compares with the backup, not the live database: collectors and chat keep
# writing on a live server, so the live counts move on while the test runs.
set -eu
cd "$(dirname "$0")"
live="docker compose"
scratch="docker compose -p askmu-restore-test"
image=public.ecr.aws/supabase/postgres:17.6.1.139
trap '$scratch down -v --remove-orphans >/dev/null 2>&1' EXIT

counts() {
  $1 exec -T db psql -U supabase_admin -d postgres -tA -F ' ' -c "
    select format('%I.%I', table_schema, table_name),
      (xpath('/row/c/text()', query_to_xml(
        format('select count(*) as c from %I.%I', table_schema, table_name), false, true, '')))[1]
    from information_schema.tables
    where table_schema in ('public', 'auth', 'storage') and table_type = 'BASE TABLE'
      and table_name not in ('schema_migrations', 'migrations')
    order by 1" | LC_ALL=C sort
}

# Rows per table inside the dump: pg_restore prints each table's data as one COPY block,
# one line per row, ending with \.
backup_counts() {
  docker run --rm -v askmu_backups:/backups:ro "$image" pg_restore --data-only -f - "$1.dump" |
    awk '/^COPY / { table = $2; rows = 0; inside = 1; next }
      inside && /^\\\.$/ { print table, rows; inside = 0; next }
      inside { rows++ }' | LC_ALL=C sort
}

$live exec -T backup sh /scripts/backup.sh now
backup=$($live exec -T backup sh -c 'ls /backups/*.dump | sort | tail -1')
backup=${backup%.dump}
backup_counts "$backup" > /tmp/askmu-backup-counts
backup_files=$(docker run --rm -v askmu_backups:/backups:ro "$image" tar -tzf "$backup.files.tar.gz" | grep -vc '/$' || true)

start=$(date +%s)
$scratch up -d --wait db auth storage
$scratch run --rm migrate
password=$($live exec -T db printenv POSTGRES_PASSWORD)
docker run --rm --network askmu-restore-test_default -e PGPASSWORD="$password" \
  -v askmu_backups:/backups:ro -v askmu-restore-test_storage:/storage \
  -v "$PWD/restore.sh:/scripts/restore.sh:ro" "$image" sh /scripts/restore.sh "$backup"
seconds=$(( $(date +%s) - start ))

counts "$scratch" > /tmp/askmu-restored-counts
restored_files=$(docker run --rm -v askmu-restore-test_storage:/storage "$image" find /storage -type f | wc -l)

echo "Tables: $(wc -l < /tmp/askmu-backup-counts) in the backup, $(wc -l < /tmp/askmu-restored-counts) restored"
echo "Rows: $(awk '{s+=$2} END {print s}' /tmp/askmu-backup-counts) in the backup, $(awk '{s+=$2} END {print s}' /tmp/askmu-restored-counts) restored"
echo "Files: $backup_files in the backup, $restored_files restored"
echo "Restore took ${seconds}s"
if diff /tmp/askmu-backup-counts /tmp/askmu-restored-counts && [ "$backup_files" -eq "$restored_files" ]; then
  echo "PASS: the restore matches the backup"
else
  echo "FAIL: the restore differs (lines above: < backup, > restored)"
  exit 1
fi
