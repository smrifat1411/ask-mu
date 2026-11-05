-- Connect a Telegram channel, or update one that is connected. Make the bot an admin of
-- the channel first. The bot then logs each ignored post with the chat id to use here.
-- trust is official only for a channel the university runs (PRD section 6), or unverified.
-- Leave username empty for a private channel. "INSERT 0 1" means done.
--
-- Local:
--   docker exec -i supabase_db_ask-mu psql -U postgres -v chat_id=-1001234567890 -v name='MU Official Telegram' -v username=mu_official -v trust=official < apps/web/supabase/scripts/add-telegram-channel.sql
-- Production:
--   psql "$DATABASE_URL" -v chat_id=-1001234567890 -v name='MU Official Telegram' -v username=mu_official -v trust=official -f apps/web/supabase/scripts/add-telegram-channel.sql

with changed as (
  insert into public.sources (kind, name, url, config)
  values (
    'telegram',
    :'name',
    'https://t.me/' || nullif(:'username', ''),
    jsonb_build_object('chat_id', :'chat_id', 'trust', :'trust'::public.ask_mu_trust)
  )
  on conflict ((config ->> 'chat_id')) where kind = 'telegram' and config ? 'chat_id'
  do update set name = excluded.name, url = excluded.url, config = excluded.config, is_active = true
  returning id, name, url, config
)
insert into public.audit_log (action, entity, entity_id, new_value)
select 'source.connect_script', 'sources', id::text,
  jsonb_build_object('name', name, 'url', url, 'config', config)
from changed;
