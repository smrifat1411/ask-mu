# The migrate job: the database's own image plus this release's migrations, so a deploy
# applies exactly the migrations of the code it ships. Built from the repository root.
FROM public.ecr.aws/supabase/postgres:17.6.1.139
COPY apps/web/supabase/migrations /migrations
COPY deploy/migrate.sh /scripts/migrate.sh
ENTRYPOINT ["sh", "/scripts/migrate.sh"]
