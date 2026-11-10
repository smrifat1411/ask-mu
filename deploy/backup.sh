#!/bin/sh
# Daily backup (NFR-REC-01) at 03:00 Dhaka time, 21:00 UTC, kept 14 days in the backups
# volume. `sh /scripts/backup.sh now` takes one at once.
#
# The schema lives in Git as migrations, so only data is dumped: every table of public,
# auth and storage, minus the two migration tables their own services fill. Uploaded
# files live outside the database, so the file store goes into a tar beside it.
# NOTE: the copy stays on this server. Batch 10 adds the off-site copy.
set -eu
export PGHOST=db PGUSER=supabase_admin PGDATABASE=postgres

take() {
  stamp=$(date -u +%Y-%m-%dT%H%M)
  pg_dump --data-only --format=custom \
    --schema=public --schema=auth --schema=storage \
    --exclude-table=auth.schema_migrations --exclude-table=storage.migrations \
    --file="/backups/$stamp.dump.part"
  tar -czf "/backups/$stamp.files.tar.gz.part" -C /storage .
  # Renamed only once both are whole, so a half-written backup never looks like one
  mv "/backups/$stamp.dump.part" "/backups/$stamp.dump"
  mv "/backups/$stamp.files.tar.gz.part" "/backups/$stamp.files.tar.gz"
  find /backups -type f -mtime +13 -delete
  echo "Backup $stamp: $(du -h "/backups/$stamp.dump" | cut -f1) data, $(du -h "/backups/$stamp.files.tar.gz" | cut -f1) files"
}

if [ "${1:-}" = now ]; then
  take
  exit
fi

while true; do
  sleep $(( (75600 - $(date -u +%s) % 86400 + 86400) % 86400 + 1 ))
  take || echo "Backup failed"
done
