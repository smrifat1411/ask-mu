# The migrate job: the database's own image plus this release's migrations, so a deploy
# applies exactly the migrations of the code it ships. It also carries the operator SQL
# scripts (set-role, approve-content, add-telegram-channel) in /sql, which RUNBOOK.md
# runs with: docker compose run --rm -T --no-deps --entrypoint psql migrate -h db ...
# The seed job runs the same image with /seed/seed.production.sql.
# Built from the repository root.
FROM public.ecr.aws/supabase/postgres:17.6.1.139
COPY apps/web/supabase/migrations /migrations
COPY apps/web/supabase/scripts /sql
COPY apps/web/supabase/seed.production.sql /seed/
COPY deploy/migrate.sh /scripts/
ENTRYPOINT ["sh", "/scripts/migrate.sh"]
