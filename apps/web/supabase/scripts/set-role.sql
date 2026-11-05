-- Set a user's role directly, and approve them. Used to create the first admin,
-- and to appoint Class Reps until the admin user page exists.
-- The user must have signed in once, so their profile exists. "INSERT 0 1" means done.
--
-- Local:
--   docker exec -i supabase_db_ask-mu psql -U postgres -v email=you@gmail.com -v role=admin < apps/web/supabase/scripts/set-role.sql
-- Production:
--   psql "$DATABASE_URL" -v email=you@gmail.com -v role=admin -f apps/web/supabase/scripts/set-role.sql

with changed as (
  update public.ask_mu_profiles p
  set role = :'role', status = 'approved', onboarded_at = coalesce(p.onboarded_at, now())
  from public.accounts a
  where a.id = p.account_id and a.is_personal_account and a.email = :'email'
  returning p.account_id, p.role, p.status
)
insert into public.audit_log (action, entity, entity_id, new_value)
select 'profile.set_role_script', 'ask_mu_profiles', account_id::text,
  jsonb_build_object('role', role, 'status', status)
from changed;
