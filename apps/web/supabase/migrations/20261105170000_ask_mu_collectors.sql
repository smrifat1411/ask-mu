/*
 * Ask MU: collectors (Batch 4)
 * A database login for the collectors, the website source, and which sources are behind.
 */

-- ----------------------------------------------------------------------------
-- Collectors parse text from outside, so they get their own role and not the service
-- role: this one cannot read a single profile. The grants are the limit, so skipping
-- row level security here widens nothing. Local runs and tests use postgres.
-- Production gives it a login once, outside the repository:
--   alter role ask_mu_collector login password '...';
-- ----------------------------------------------------------------------------
do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'ask_mu_collector') then
    create role ask_mu_collector nologin bypassrls;
  end if;
end;
$$;

grant ask_mu_collector to postgres with set true;

grant usage on schema public, extensions to ask_mu_collector;
grant select, insert, update on public.notices to ask_mu_collector;
grant select, insert on public.notice_sources to ask_mu_collector;
grant select on public.sources to ask_mu_collector;
grant update (last_success_at, last_failure_at, last_error) on public.sources to ask_mu_collector;

-- ----------------------------------------------------------------------------
-- Sources
-- A connected Telegram channel is allowed by chat_id (see add-telegram-channel.sql).
-- The name matches the row the first import created, so that row is reused.
-- ----------------------------------------------------------------------------
create unique index ix_sources_telegram_chat on public.sources ((config ->> 'chat_id'))
  where kind = 'telegram' and config ? 'chat_id';

insert into public.sources (kind, name, url)
select 'website', 'MU Website Notices', 'https://metrouni.edu.bd/sites/university/announcement'
where not exists (
  select 1 from public.sources where kind = 'website' and name = 'MU Website Notices'
);

-- ----------------------------------------------------------------------------
-- Sources that are behind (FR-NTC-12). A source counts as behind after an hour with
-- no success, which covers a crash as well as a failure: a dead collector writes no
-- last_failure_at. An hour is four website runs, so one slow run warns nobody.
-- Guests see the name and the time, never config or last_error.
-- ----------------------------------------------------------------------------
create or replace function public.ask_mu_sources_behind ()
  returns table (
    name text,
    last_success_at timestamptz
  )
  language sql
  stable
  security definer
  set search_path = ''
as $$
  select s.name, s.last_success_at
  from public.sources s
  where s.is_active
    and (s.config ->> 'forwarded') is distinct from 'true'
    and (s.last_success_at is null or s.last_success_at < now() - interval '1 hour')
  order by s.name;
$$;

grant execute on function public.ask_mu_sources_behind () to anon, authenticated;
