-- Approve content from the command line, for a first load before anyone can sign in.
-- The review page at /home/review does the same per row. Read the row first: approval
-- says a person checked this text, in both languages, against its source.
-- key is one row's key, or all for every draft not rejected. A row whose source changed
-- is not a draft, so it needs its own key. email must be an approved admin, who becomes the owner.
-- If one draft lacks a language, the whole run stops and nothing changes.
-- "INSERT 0 n" means n rows approved. "INSERT 0 0" means the key or the admin is wrong.
--
-- Local:
--   docker exec -i supabase_db_ask-mu psql -U postgres -v email=you@gmail.com -v key=fees-undergraduate < apps/web/supabase/scripts/approve-content.sql
-- Production:
--   psql "$DATABASE_URL" -v email=you@gmail.com -v key=all -f apps/web/supabase/scripts/approve-content.sql

with reviewer as (
  select a.id
  from public.accounts a
  join public.ask_mu_profiles p on p.account_id = a.id
  where a.email = :'email' and p.role = 'admin' and p.status = 'approved'
),
changed as (
  update public.content c
  set last_reviewed_at = now(), owner = r.id, needs_review = false, rejected_at = null
  from reviewer r
  where c.key = :'key' or (:'key' = 'all' and c.last_reviewed_at is null and c.rejected_at is null)
  returning c.key, c.owner, c.last_reviewed_at
)
insert into public.audit_log (actor, action, entity, entity_id, new_value)
select owner, 'content.review_script', 'content', key,
  jsonb_build_object('last_reviewed_at', last_reviewed_at, 'needs_review', false)
from changed;
