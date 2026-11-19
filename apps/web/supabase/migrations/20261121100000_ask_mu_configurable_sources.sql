/*
 * Ask MU: sources from configuration (Batch 24a)
 *
 * An admin adds, tests, edits, archives and restores sources on the Sources page, and sets
 * the monitor's alert rules there. The collectors read every source from this table, so no
 * source name or address is code any more. The database keeps what a form could skip: a
 * listing only on metrouni.edu.bd (the one layout the collector reads; other sites come with
 * their own reader in 24b), a source saved only from a passing test of the same address by
 * the same admin, 2 seconds between requests, at most 10 listing pages a run.
 */

-- ----------------------------------------------------------------------------
-- Sources: archived (kept with its notices and the pages it has read, never fetched),
-- the wait between requests and the listing pages a run reads.
-- ----------------------------------------------------------------------------
alter table public.sources
  add column archived_at timestamptz,
  add column archived_by uuid references auth.users (id) on delete set null,
  add column delay_seconds integer not null default 2 check (delay_seconds between 2 and 10),
  add column pages_per_run integer not null default 10 check (pages_per_run between 1 and 10);

comment on column public.sources.archived_at is 'Archived: hidden and never fetched. Its notices keep their source, and Restore does not read old pages again.';
comment on column public.sources.delay_seconds is 'Seconds between two requests to the site. At least 2, so Ask MU stays polite.';
comment on column public.sources.pages_per_run is 'Listing pages a run reads at most. 10 pages hold about 100 notices.';

-- The page check is found by this flag, not by its name, which an admin could change
update public.sources set config = config || '{"page_check": true}'
  where kind = 'website' and name = 'MU Page Check';

update public.sources
  set config = config || '{"trust": "official", "kinds": ["notice_board", "exam_schedule", "class_routine"]}'
  where kind = 'website' and name = 'MU Website Notices';

alter table public.sources
  add constraint sources_listing_address check (
    kind <> 'website' or config ? 'page_check'
    or url ~ '^https://metrouni\.edu\.bd/sites/[a-z0-9_-]+/announcement$'
  ),
  add constraint sources_trust check (
    config ->> 'trust' is null or config ->> 'trust' in ('official', 'unverified')
  ),
  add constraint sources_kinds check (
    config -> 'kinds' is null or (
      jsonb_typeof(config -> 'kinds') = 'array'
      and jsonb_array_length(config -> 'kinds') > 0
      and config -> 'kinds' <@ '["notice_board", "exam_schedule", "class_routine"]'::jsonb
    )
  ),
  add constraint sources_department check (
    config ->> 'department' is null
    or config ->> 'department' in ('cse', 'eee', 'swe', 'ds', 'bba', 'eco', 'eng', 'law')
  ),
  add constraint sources_telegram_channel check (
    kind <> 'telegram' or config ? 'forwarded' or config ? 'chat_id' or config ? 'username'
  );

create unique index ix_sources_name on public.sources (lower(name));
create unique index ix_sources_listing_url on public.sources (url) where kind = 'website';
create unique index ix_sources_telegram_username on public.sources (lower(config ->> 'username'))
  where kind = 'telegram' and config ? 'username';

-- ----------------------------------------------------------------------------
-- The monitor's rules, set on the Sources page. The floors: a check at least every hour
-- and at most every minute, 1 to 10 failures before an alert, and a backup counted late
-- only after a day and an hour, since it runs once a day.
-- ----------------------------------------------------------------------------
alter table public.app_settings
  add column monitor_every_minutes integer not null default 5 check (monitor_every_minutes between 1 and 60),
  add column alert_after_failures integer not null default 2 check (alert_after_failures between 1 and 10),
  add column backup_late_hours integer not null default 26 check (backup_late_hours between 25 and 72);

-- ----------------------------------------------------------------------------
-- Tests: an admin asks, a collector reads the first page once (or the monitor asks
-- Telegram), and writes what it found. Saving a source needs a passing test of the same
-- address by the same admin, so the address saved is always one that was read.
-- ----------------------------------------------------------------------------
create table public.source_tests (
  id uuid primary key default extensions.uuid_generate_v4 (),
  kind public.ask_mu_source_kind not null check (kind in ('website', 'telegram')),
  address text not null check (length(address) between 1 and 300),
  requested_by uuid not null references auth.users (id) on delete cascade,
  requested_at timestamptz not null default now(),
  started_at timestamptz,
  finished_at timestamptz,
  state text check (state in ('ok', 'unchecked', 'failed')),
  result jsonb,
  error text,
  used_at timestamptz
);

comment on table public.source_tests is 'Test before Save on the Sources page. Read and written only through functions, and by the collectors.';

alter table public.source_tests enable row level security;
revoke all on public.source_tests from public, anon, authenticated, service_role;
grant select, update (started_at, finished_at, state, result, error) on public.source_tests to ask_mu_collector;
-- The server's own key, which the end-to-end tests use as a stand-in collector
grant select, update, delete on public.source_tests to service_role;

create or replace function public.ask_mu_request_source_test (p_kind text, p_address text)
  returns uuid
  language plpgsql
  security definer
  set search_path = ''
as $$
declare
  v_address text := regexp_replace(btrim(coalesce(p_address, '')), '/+$', '');
  v_handle text;
  v_dup public.sources;
  v_error text;
  v_id uuid;
begin
  if public.ask_mu_is_admin() is not true then
    raise exception 'ask_mu_not_allowed';
  end if;

  if p_kind not in ('website', 'telegram') or v_address = '' or length(v_address) > 300 then
    raise exception 'ask_mu_invalid_input';
  end if;

  -- One test at a time per admin, and not more than one every 5 seconds
  if exists (
    select 1 from public.source_tests t
    where t.requested_by = (select auth.uid())
      and (t.requested_at > now() - interval '5 seconds'
        or (t.finished_at is null and t.requested_at > now() - interval '2 minutes'))
  ) then
    raise exception 'ask_mu_too_soon';
  end if;

  delete from public.source_tests where requested_at < now() - interval '1 day';

  v_handle := lower(ltrim(v_address, '@'));

  if p_kind = 'telegram' and v_address !~ '^(@[A-Za-z][A-Za-z0-9_]{4,31}|-100[0-9]{6,15})$' then
    v_error := 'ask_mu_test_telegram_handle';
  elsif p_kind = 'website' and v_address !~* '^https://' then
    v_error := 'ask_mu_test_https';
  else
    -- Already a source, archived ones too (those are restored instead)
    select s.* into v_dup from public.sources s
    where (p_kind = 'website' and s.kind = 'website' and lower(s.url) = lower(v_address))
      or (p_kind = 'telegram' and s.kind = 'telegram'
        and (lower(s.config ->> 'username') = v_handle or s.config ->> 'chat_id' = v_address))
    limit 1;

    if v_dup.id is not null then
      v_error := case when v_dup.archived_at is null then 'ask_mu_source_exists' else 'ask_mu_source_archived' end;
    end if;
  end if;

  -- What the database can tell on its own fails at once; the rest waits for a collector
  insert into public.source_tests (kind, address, requested_by, started_at, finished_at, state, result, error)
  values (p_kind::public.ask_mu_source_kind, v_address, (select auth.uid()),
    case when v_error is not null then now() end,
    case when v_error is not null then now() end,
    case when v_error is not null then 'failed' end,
    case when v_dup.id is not null then jsonb_build_object('name', v_dup.name) end,
    v_error)
  returning id into v_id;

  return v_id;
end;
$$;

grant execute on function public.ask_mu_request_source_test (text, text) to authenticated;

-- The page asks every 2 seconds. A test no collector picked up in 2 minutes has failed.
create or replace function public.ask_mu_source_test (p_test uuid)
  returns table (
    waiting boolean,
    state text,
    result jsonb,
    error text
  )
  language sql
  stable
  security definer
  set search_path = ''
as $$
  select
    t.finished_at is null and t.requested_at > now() - interval '2 minutes',
    case when t.finished_at is null and t.requested_at <= now() - interval '2 minutes' then 'failed' else t.state end,
    t.result,
    case when t.finished_at is null and t.requested_at <= now() - interval '2 minutes' then 'ask_mu_test_timeout' else t.error end
  from public.source_tests t
  where t.id = p_test and t.requested_by = (select auth.uid()) and public.ask_mu_is_admin();
$$;

grant execute on function public.ask_mu_source_test (uuid) to authenticated;

-- ----------------------------------------------------------------------------
-- Add a source from a passing test, audited. A Telegram channel may be saved before the
-- bot is set up ("unchecked"); a website only after a page was read.
-- ----------------------------------------------------------------------------
create or replace function public.ask_mu_add_source (
  p_test uuid,
  p_name text,
  p_trust text,
  p_department public.ask_mu_department,
  p_kinds text[],
  p_every_minutes integer
)
  returns uuid
  language plpgsql
  security definer
  set search_path = ''
as $$
declare
  v_test public.source_tests;
  v_name text := btrim(coalesce(p_name, ''));
  v_row public.sources;
begin
  if public.ask_mu_is_admin() is not true then
    raise exception 'ask_mu_not_allowed';
  end if;

  select * into v_test from public.source_tests
  where id = p_test and requested_by = (select auth.uid())
  for update;

  if v_test.id is null or v_test.used_at is not null or v_test.finished_at is null
    or v_test.finished_at < now() - interval '30 minutes'
    or not (v_test.state = 'ok' or (v_test.state = 'unchecked' and v_test.kind = 'telegram'))
  then
    raise exception 'ask_mu_test_first';
  end if;

  if length(v_name) not between 3 and 60 or p_trust is null or p_trust not in ('official', 'unverified') then
    raise exception 'ask_mu_invalid_input';
  end if;

  if exists (select 1 from public.sources where lower(name) = lower(v_name)) then
    raise exception 'ask_mu_source_name_taken';
  end if;

  if v_test.kind = 'website' then
    if p_every_minutes is null or p_every_minutes not in (5, 15, 30, 60) or coalesce(cardinality(p_kinds), 0) = 0 then
      raise exception 'ask_mu_invalid_input';
    end if;

    insert into public.sources (kind, name, url, config, every_minutes)
    values ('website', v_name, v_test.address,
      jsonb_strip_nulls(jsonb_build_object('trust', p_trust, 'kinds', to_jsonb(p_kinds), 'department', p_department)),
      p_every_minutes)
    returning * into v_row;
  else
    insert into public.sources (kind, name, url, config)
    values ('telegram', v_name,
      'https://t.me/' || coalesce(v_test.result ->> 'username',
        case when v_test.address like '@%' then substr(v_test.address, 2) end),
      jsonb_strip_nulls(jsonb_build_object(
        'chat_id', coalesce(v_test.result ->> 'chat_id', case when v_test.address like '-100%' then v_test.address end),
        'username', lower(coalesce(v_test.result ->> 'username', case when v_test.address like '@%' then substr(v_test.address, 2) end)),
        'trust', p_trust,
        'department', p_department)))
    returning * into v_row;
  end if;

  update public.source_tests set used_at = now() where id = p_test;

  insert into public.audit_log (actor, action, entity, entity_id, old_value, new_value)
    values ((select auth.uid()), 'source.add', 'source', v_row.name, null,
      jsonb_strip_nulls(jsonb_build_object('kind', v_row.kind, 'url', v_row.url, 'config', v_row.config,
        'every_minutes', v_row.every_minutes)));

  return v_row.id;
end;
$$;

grant execute on function public.ask_mu_add_source (uuid, text, text, public.ask_mu_department, text[], integer) to authenticated;

-- ----------------------------------------------------------------------------
-- Settings: name, label, department, kinds, how often, the wait, pages per run, and
-- paused. Replaces ask_mu_set_source. The address is not here: a new address is a new
-- source, so each keeps its own record of the pages it has read. The page check keeps its
-- day and has no details to change. Audited with what changed.
-- ----------------------------------------------------------------------------
drop function public.ask_mu_set_source (uuid, integer, boolean);

create or replace function public.ask_mu_update_source (
  p_source uuid,
  p_name text,
  p_trust text,
  p_department public.ask_mu_department,
  p_kinds text[],
  p_every_minutes integer,
  p_delay_seconds integer,
  p_pages_per_run integer,
  p_active boolean
)
  returns void
  language plpgsql
  security definer
  set search_path = ''
as $$
declare
  v_row public.sources;
  v_name text := btrim(coalesce(p_name, ''));
  v_listing boolean;
  v_config jsonb;
  v_old jsonb;
  v_new jsonb;
begin
  if public.ask_mu_is_admin() is not true then
    raise exception 'ask_mu_not_allowed';
  end if;

  select * into v_row from public.sources where id = p_source for update;

  if v_row.id is null or v_row.archived_at is not null or v_row.config ? 'forwarded' or p_active is null then
    raise exception 'ask_mu_invalid_input';
  end if;

  v_listing := v_row.kind = 'website' and not v_row.config ? 'page_check';

  if v_row.config ? 'page_check' then
    -- Only paused or not: the page check reads every answer's page once a day
    if v_name <> v_row.name or p_every_minutes is distinct from v_row.every_minutes
      or p_delay_seconds is distinct from v_row.delay_seconds or p_pages_per_run is distinct from v_row.pages_per_run
    then
      raise exception 'ask_mu_invalid_input';
    end if;

    v_config := v_row.config;
  else
    if length(v_name) not between 3 and 60 or p_trust is null or p_trust not in ('official', 'unverified')
      or (v_listing and (p_every_minutes is null or p_every_minutes not in (5, 15, 30, 60) or coalesce(cardinality(p_kinds), 0) = 0))
      or (not v_listing and (p_every_minutes is distinct from v_row.every_minutes or cardinality(p_kinds) > 0))
    then
      raise exception 'ask_mu_invalid_input';
    end if;

    if exists (select 1 from public.sources where lower(name) = lower(v_name) and id <> p_source) then
      raise exception 'ask_mu_source_name_taken';
    end if;

    v_config := (v_row.config - 'trust' - 'kinds' - 'department') || jsonb_strip_nulls(jsonb_build_object(
      'trust', p_trust,
      'kinds', case when v_listing then to_jsonb(p_kinds) end,
      'department', p_department));
  end if;

  v_old := jsonb_strip_nulls(jsonb_build_object(
    'name', case when v_name <> v_row.name then v_row.name end,
    'trust', case when v_config -> 'trust' is distinct from v_row.config -> 'trust' then v_row.config -> 'trust' end,
    'department', case when v_config -> 'department' is distinct from v_row.config -> 'department' then coalesce(v_row.config -> 'department', '"all"') end,
    'kinds', case when v_config -> 'kinds' is distinct from v_row.config -> 'kinds' then v_row.config -> 'kinds' end,
    'every_minutes', case when p_every_minutes <> v_row.every_minutes then v_row.every_minutes end,
    'delay_seconds', case when p_delay_seconds <> v_row.delay_seconds then v_row.delay_seconds end,
    'pages_per_run', case when p_pages_per_run <> v_row.pages_per_run then v_row.pages_per_run end,
    'is_active', case when p_active <> v_row.is_active then v_row.is_active end));

  if v_old = '{}'::jsonb then
    return;
  end if;

  v_new := jsonb_strip_nulls(jsonb_build_object(
    'name', case when v_name <> v_row.name then v_name end,
    'trust', case when v_old ? 'trust' then v_config -> 'trust' end,
    'department', case when v_old ? 'department' then coalesce(v_config -> 'department', '"all"') end,
    'kinds', case when v_old ? 'kinds' then v_config -> 'kinds' end,
    'every_minutes', case when v_old ? 'every_minutes' then p_every_minutes end,
    'delay_seconds', case when v_old ? 'delay_seconds' then p_delay_seconds end,
    'pages_per_run', case when v_old ? 'pages_per_run' then p_pages_per_run end,
    'is_active', case when v_old ? 'is_active' then p_active end));

  update public.sources
  set name = v_name, config = v_config, every_minutes = p_every_minutes,
    delay_seconds = coalesce(p_delay_seconds, delay_seconds), pages_per_run = coalesce(p_pages_per_run, pages_per_run),
    is_active = p_active
  where id = p_source;

  insert into public.audit_log (actor, action, entity, entity_id, old_value, new_value)
    values ((select auth.uid()), 'source.settings', 'source', v_name, v_old, v_new);
end;
$$;

grant execute on function public.ask_mu_update_source (uuid, text, text, public.ask_mu_department, text[], integer, integer, integer, boolean) to authenticated;

-- Archive and Restore. Restore brings a source back paused, so nothing fetches by surprise.
create or replace function public.ask_mu_archive_source (p_source uuid)
  returns void
  language plpgsql
  security definer
  set search_path = ''
as $$
declare
  v_row public.sources;
begin
  if public.ask_mu_is_admin() is not true then
    raise exception 'ask_mu_not_allowed';
  end if;

  select * into v_row from public.sources where id = p_source for update;

  if v_row.id is null or v_row.archived_at is not null or v_row.config ? 'forwarded' or v_row.config ? 'page_check' then
    raise exception 'ask_mu_invalid_input';
  end if;

  update public.sources
  set archived_at = now(), archived_by = (select auth.uid()), fetch_requested_at = null
  where id = p_source;

  insert into public.audit_log (actor, action, entity, entity_id, old_value, new_value)
    values ((select auth.uid()), 'source.archive', 'source', v_row.name,
      jsonb_build_object('is_active', v_row.is_active), jsonb_build_object('archived', true));
end;
$$;

create or replace function public.ask_mu_restore_source (p_source uuid)
  returns void
  language plpgsql
  security definer
  set search_path = ''
as $$
declare
  v_row public.sources;
begin
  if public.ask_mu_is_admin() is not true then
    raise exception 'ask_mu_not_allowed';
  end if;

  select * into v_row from public.sources where id = p_source for update;

  if v_row.id is null or v_row.archived_at is null then
    raise exception 'ask_mu_invalid_input';
  end if;

  update public.sources set archived_at = null, archived_by = null, is_active = false where id = p_source;

  insert into public.audit_log (actor, action, entity, entity_id, old_value, new_value)
    values ((select auth.uid()), 'source.restore', 'source', v_row.name,
      jsonb_build_object('archived', true), jsonb_build_object('archived', false, 'is_active', false));
end;
$$;

grant execute on function public.ask_mu_archive_source (uuid) to authenticated;
grant execute on function public.ask_mu_restore_source (uuid) to authenticated;

-- ----------------------------------------------------------------------------
-- An archived source is never behind and never fetched.
-- ----------------------------------------------------------------------------
create or replace function public.ask_mu_source_is_behind (p_source public.sources)
  returns boolean
  language sql
  stable
  set search_path = ''
as $$
  select p_source.is_active
    and p_source.archived_at is null
    and (p_source.config ->> 'forwarded') is distinct from 'true'
    and (
      p_source.last_success_at is null
      or p_source.last_success_at < now() - coalesce(
        (p_source.config ->> 'behind_after')::interval,
        greatest(interval '1 hour', make_interval(mins => 2 * coalesce(p_source.every_minutes, 0)))
      )
    );
$$;

create or replace function public.ask_mu_request_fetch (p_source uuid)
  returns void
  language plpgsql
  security definer
  set search_path = ''
as $$
declare
  v_row public.sources;
begin
  if public.ask_mu_is_admin() is not true then
    raise exception 'ask_mu_not_allowed';
  end if;

  select * into v_row from public.sources where id = p_source for update;

  if v_row.id is null or v_row.every_minutes is null or not v_row.is_active or v_row.archived_at is not null then
    raise exception 'ask_mu_invalid_input';
  end if;

  if v_row.fetch_requested_at > now() - interval '60 seconds' then
    raise exception 'ask_mu_too_soon';
  end if;

  update public.sources set fetch_requested_at = now() where id = p_source;

  insert into public.audit_log (actor, action, entity, entity_id, old_value, new_value)
    values ((select auth.uid()), 'source.fetch', 'source', v_row.name,
      jsonb_build_object('fetch_requested_at', v_row.fetch_requested_at),
      jsonb_build_object('fetch_requested_at', now()));
end;
$$;

-- ----------------------------------------------------------------------------
-- Source health, as in 20261120100000_ask_mu_collector_controls.sql, plus each source's
-- settings and whether it is archived. Archived sources come last.
-- ----------------------------------------------------------------------------
drop function public.ask_mu_source_health ();

create function public.ask_mu_source_health ()
  returns table (
    id uuid,
    name text,
    kind public.ask_mu_source_kind,
    forwarded boolean,
    page_check boolean,
    is_active boolean,
    behind boolean,
    last_success_at timestamptz,
    last_failure_at timestamptz,
    last_error text,
    item_count bigint,
    every_minutes integer,
    next_run_at timestamptz,
    fetch_state text,
    fetch_wait_seconds integer,
    paused_by text,
    paused_at timestamptz,
    url text,
    channel text,
    trust text,
    department public.ask_mu_department,
    kinds text[],
    delay_seconds integer,
    pages_per_run integer,
    archived_at timestamptz,
    archived_by text
  )
  language sql
  stable
  security definer
  set search_path = ''
as $$
  select s.id, s.name, s.kind,
    coalesce(s.config ->> 'forwarded' = 'true', false),
    s.config ? 'page_check',
    s.is_active,
    public.ask_mu_source_is_behind(s),
    s.last_success_at, s.last_failure_at, s.last_error,
    case when s.config ? 'page_check'
      then (select count(distinct c.source_url) from public.content c where c.source_checked_at is not null)
      else (select count(*) from public.notice_sources ns where ns.source_id = s.id)
    end,
    s.every_minutes,
    case when s.is_active and s.archived_at is null and s.every_minutes is not null
      then greatest(now(), coalesce(s.run_started_at + make_interval(mins => s.every_minutes), now()))
    end,
    case
      when s.every_minutes is null or s.archived_at is not null then null
      when s.fetch_requested_at > coalesce(s.run_started_at, '-infinity') then 'asked'
      -- A run cut off (a deploy restarts the collector) reports neither, so after an hour
      -- it no longer counts as running; the longest run, the page check, takes about 10 minutes
      when s.run_started_at > greatest(coalesce(s.last_success_at, '-infinity'), coalesce(s.last_failure_at, '-infinity'))
        and s.run_started_at > now() - interval '1 hour' then 'running'
    end,
    coalesce(greatest(0, ceil(60 - extract(epoch from now() - s.fetch_requested_at)))::integer, 0),
    p.name, p.created_at,
    s.url,
    case when s.kind = 'telegram' then coalesce('@' || (s.config ->> 'username'), s.config ->> 'chat_id') end,
    s.config ->> 'trust',
    (s.config ->> 'department')::public.ask_mu_department,
    case when s.config ? 'kinds' then array(select jsonb_array_elements_text(s.config -> 'kinds')) end,
    s.delay_seconds, s.pages_per_run,
    s.archived_at, ab.name::text
  from public.sources s
  left join lateral (
    select a.name::text as name, l.created_at
    from public.audit_log l
    left join public.accounts a on a.id = l.actor
    where not s.is_active and l.action in ('source.settings', 'source.restore') and l.entity_id = s.name
      and l.new_value ->> 'is_active' = 'false'
    order by l.id desc
    limit 1
  ) p on true
  left join public.accounts ab on ab.id = s.archived_by
  where public.ask_mu_is_admin()
  order by s.archived_at nulls first, 4, s.every_minutes nulls last, s.name;
$$;

grant execute on function public.ask_mu_source_health () to authenticated;

-- ----------------------------------------------------------------------------
-- The alert rules: on the Sources page with the alert state, set by an admin, read by the
-- monitor every 15 seconds.
-- ----------------------------------------------------------------------------
drop function public.ask_mu_alert_state ();

create function public.ask_mu_alert_state ()
  returns table (
    ready boolean,
    test_state text,
    test_sent_at timestamptz,
    test_error text,
    test_wait_seconds integer,
    monitor_every_minutes integer,
    alert_after_failures integer,
    backup_late_hours integer
  )
  language sql
  stable
  security definer
  set search_path = ''
as $$
  select s.alerts_ready,
    case when s.test_alert_requested_at > coalesce(s.test_alert_sent_at, '-infinity') then 'asked' end,
    s.test_alert_sent_at, s.test_alert_error,
    coalesce(greatest(0, ceil(60 - extract(epoch from now() - s.test_alert_requested_at)))::integer, 0),
    s.monitor_every_minutes, s.alert_after_failures, s.backup_late_hours
  from public.app_settings s
  where public.ask_mu_is_admin();
$$;

grant execute on function public.ask_mu_alert_state () to authenticated;

create or replace function public.ask_mu_set_monitor (p_every_minutes integer, p_alert_after integer, p_backup_hours integer)
  returns void
  language plpgsql
  security definer
  set search_path = ''
as $$
declare
  v_row public.app_settings;
begin
  if public.ask_mu_is_admin() is not true then
    raise exception 'ask_mu_not_allowed';
  end if;

  if p_every_minutes is null or p_alert_after is null or p_backup_hours is null then
    raise exception 'ask_mu_invalid_input';
  end if;

  select * into v_row from public.app_settings for update;

  if (p_every_minutes, p_alert_after, p_backup_hours) = (v_row.monitor_every_minutes, v_row.alert_after_failures, v_row.backup_late_hours) then
    return;
  end if;

  -- The check constraints refuse values past the floors
  update public.app_settings
  set monitor_every_minutes = p_every_minutes, alert_after_failures = p_alert_after, backup_late_hours = p_backup_hours
  where id;

  insert into public.audit_log (actor, action, entity, entity_id, old_value, new_value)
    values ((select auth.uid()), 'source.monitor', 'app_settings', 'alerts',
      jsonb_build_object('every_minutes', v_row.monitor_every_minutes, 'alert_after', v_row.alert_after_failures, 'backup_hours', v_row.backup_late_hours),
      jsonb_build_object('every_minutes', p_every_minutes, 'alert_after', p_alert_after, 'backup_hours', p_backup_hours));
end;
$$;

grant execute on function public.ask_mu_set_monitor (integer, integer, integer) to authenticated;

-- The monitor's tick now also learns the rules
drop function public.ask_mu_monitor_tick (boolean);

create function public.ask_mu_monitor_tick (p_ready boolean)
  returns table (
    test_waiting boolean,
    every_minutes integer,
    alert_after integer,
    backup_hours integer
  )
  language sql
  security definer
  set search_path = ''
as $$
  update public.app_settings set alerts_ready = coalesce(p_ready, false) where id
  returning alerts_ready and coalesce(test_alert_requested_at > coalesce(test_alert_sent_at, '-infinity'), false),
    monitor_every_minutes, alert_after_failures, backup_late_hours;
$$;

revoke all on function public.ask_mu_monitor_tick (boolean) from public, anon, authenticated, service_role;
grant execute on function public.ask_mu_monitor_tick (boolean) to ask_mu_collector;
