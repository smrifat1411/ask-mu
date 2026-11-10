-- Set a user's role directly, and approve them. The deploy seeds the first admin with
-- it (deploy/seed-admin.sh); it also recovers an admin when none is left.
-- The account must exist, so its profile does. "INSERT 0 1" means done; "INSERT 0 0"
-- means no such account, or the role and approval already held (nothing written).
--
-- Local:
--   docker exec -i supabase_db_ask-mu psql -U postgres -v email=you@gmail.com -v role=admin < apps/web/supabase/scripts/set-role.sql
-- Production (the script ships in the migrate image, see deploy/RUNBOOK.md):
--   docker compose run --rm -T --no-deps --entrypoint psql migrate -h db -U postgres -v email=you@gmail.com -v role=admin -f /sql/set-role.sql

with changed as (
  update public.ask_mu_profiles p
  set role = :'role', status = 'approved', onboarded_at = coalesce(p.onboarded_at, now())
  from public.accounts a
  where a.id = p.account_id and a.email = :'email'
    and (p.role is distinct from :'role' or p.status is distinct from 'approved'
      or p.onboarded_at is null)
  returning p.account_id, p.role, p.status
)
insert into public.audit_log (action, entity, entity_id, new_value)
select 'profile.set_role_script', 'ask_mu_profiles', account_id::text,
  jsonb_build_object('role', role, 'status', status)
from changed;
