/*
 * Ask MU: any website (Batch 24b)
 *
 * Besides the university's listings, an admin can add any public website: a listing read
 * with CSS selectors the admin writes, or an RSS or Atom feed. The collector checks that
 * every address it is about to read (each request and each redirect) resolves only to public
 * addresses, and obeys robots.txt. The database keeps what it can on its own: https only, no
 * port or user name in the address, Official only for metrouni.edu.bd, each reader's own
 * settings, and the address and selectors saved only from a passing test of the same ones.
 */

-- ----------------------------------------------------------------------------
-- Readers: 'mu' (the university's listing layout, built in), 'selectors' (a listing read
-- with an admin's CSS selectors), 'feed' (RSS or Atom). Selectors: link and title needed,
-- date and body optional, each 1 to 200 characters.
-- ----------------------------------------------------------------------------
create or replace function public.ask_mu_valid_selectors (p jsonb)
  returns boolean
  language sql
  immutable
  set search_path = ''
as $$
  select case when jsonb_typeof(p) = 'object' then
    p ? 'link' and p ? 'title' and (
      select bool_and(key in ('link', 'title', 'date', 'body')
        and jsonb_typeof(value) = 'string' and length(value #>> '{}') between 1 and 200)
      from jsonb_each(p))
  else false end;
$$;

update public.sources set config = config || '{"reader": "mu"}'
  where kind = 'website' and not config ? 'page_check';

-- An address the collector may be asked to read: https, a host name with no port or user
-- name (so no "https://user@10.0.0.1" or ":5432"), and no spaces
create or replace function public.ask_mu_web_address (p text)
  returns boolean
  language sql
  immutable
  set search_path = ''
as $$
  select p ~ '^https://[^/?#@:[:space:]]+([/?][^[:space:]]*)?$' and length(p) <= 300;
$$;

-- A check runs as whoever writes the row, so every role that updates sources or tests (the
-- collectors mark runs, the end-to-end tests stand in for a collector) runs these two. Both
-- only read their argument.
grant execute on function public.ask_mu_valid_selectors (jsonb), public.ask_mu_web_address (text)
  to ask_mu_collector, authenticated, service_role;

alter table public.sources
  drop constraint sources_listing_address,
  add constraint sources_listing_address check (
    kind <> 'website' or config ? 'page_check' or (
      public.ask_mu_web_address(url)
      and case config ->> 'reader'
        when 'mu' then url ~ '^https://metrouni\.edu\.bd/sites/[a-z0-9_-]+/announcement$' and not config ? 'selectors'
        when 'feed' then not config ? 'selectors'
        when 'selectors' then public.ask_mu_valid_selectors(config -> 'selectors')
        else false
      end
    )
  ),
  -- Only the university's own site can vouch for its notices
  add constraint sources_official_host check (
    kind <> 'website' or config ->> 'trust' is distinct from 'official'
    or url ~ '^https://metrouni\.edu\.bd/'
  ),
  -- Notice kinds are the university layout's filing; other readers keep every item
  add constraint sources_kinds_reader check (
    not config ? 'kinds' or config ->> 'reader' = 'mu'
  );

-- ----------------------------------------------------------------------------
-- Tests carry the reader and the selectors, so Save takes both from what was read
-- ----------------------------------------------------------------------------
alter table public.source_tests
  add column reader text check (reader in ('mu', 'feed', 'selectors')),
  add column selectors jsonb check (selectors is null or public.ask_mu_valid_selectors(selectors));

drop function public.ask_mu_request_source_test (text, text);

create function public.ask_mu_request_source_test (
  p_kind text,
  p_address text,
  p_reader text default null,
  p_selectors jsonb default null
)
  returns uuid
  language plpgsql
  security definer
  set search_path = ''
as $$
declare
  v_address text := regexp_replace(regexp_replace(btrim(coalesce(p_address, '')), '/+$', ''), '^https://', 'https://', 'i');
  v_handle text;
  v_reader text;
  v_selectors jsonb;
  v_dup public.sources;
  v_error text;
  v_id uuid;
begin
  if public.ask_mu_is_admin() is not true then
    raise exception 'ask_mu_not_allowed';
  end if;

  if p_kind not in ('website', 'telegram') or v_address = '' or length(v_address) > 300
    or (p_reader is not null and p_reader not in ('listing', 'feed'))
  then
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

  if p_kind = 'website' then
    v_reader := case
      when p_reader = 'feed' then 'feed'
      when v_address ~ '^https://metrouni\.edu\.bd/sites/[a-z0-9_-]+/announcement$' then 'mu'
      else 'selectors'
    end;

    -- Empty selectors are left out; the date and the text are optional
    if v_reader = 'selectors' then
      select jsonb_object_agg(key, btrim(value #>> '{}')) into v_selectors
      from jsonb_each(case when jsonb_typeof(p_selectors) = 'object' then p_selectors else '{}' end)
      where jsonb_typeof(value) = 'string' and btrim(value #>> '{}') <> '';
    end if;
  end if;

  if p_kind = 'telegram' and v_address !~ '^(@[A-Za-z][A-Za-z0-9_]{4,31}|-100[0-9]{6,15})$' then
    v_error := 'ask_mu_test_telegram_handle';
  elsif p_kind = 'website' and v_address !~ '^https://' then
    v_error := 'ask_mu_test_https';
  elsif p_kind = 'website' and not public.ask_mu_web_address(v_address) then
    v_error := 'ask_mu_test_address';
  elsif v_reader = 'selectors' and not coalesce(public.ask_mu_valid_selectors(v_selectors), false) then
    v_error := 'ask_mu_test_need_selectors';
    v_selectors := null;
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
  insert into public.source_tests (kind, address, reader, selectors, requested_by, started_at, finished_at, state, result, error)
  values (p_kind::public.ask_mu_source_kind, v_address, v_reader, v_selectors, (select auth.uid()),
    case when v_error is not null then now() end,
    case when v_error is not null then now() end,
    case when v_error is not null then 'failed' end,
    case when v_dup.id is not null then jsonb_build_object('name', v_dup.name) end,
    v_error)
  returning id into v_id;

  return v_id;
end;
$$;

grant execute on function public.ask_mu_request_source_test (text, text, text, jsonb) to authenticated;

-- ----------------------------------------------------------------------------
-- Save: the reader and the selectors come from the test row, like the address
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
  v_reader text;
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
    -- A test from before this migration read the university layout
    v_reader := coalesce(v_test.reader, 'mu');

    if p_every_minutes is null or p_every_minutes not in (5, 15, 30, 60)
      or (v_reader = 'mu' and coalesce(cardinality(p_kinds), 0) = 0)
      or (v_reader <> 'mu' and cardinality(p_kinds) > 0)
    then
      raise exception 'ask_mu_invalid_input';
    end if;

    if p_trust = 'official' and v_test.address !~ '^https://metrouni\.edu\.bd/' then
      raise exception 'ask_mu_source_official_host';
    end if;

    insert into public.sources (kind, name, url, config, every_minutes)
    values ('website', v_name, v_test.address,
      jsonb_strip_nulls(jsonb_build_object('reader', v_reader, 'selectors', v_test.selectors, 'trust', p_trust,
        'kinds', case when v_reader = 'mu' then to_jsonb(p_kinds) end, 'department', p_department)),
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

-- ----------------------------------------------------------------------------
-- Settings: as in 24a, with the kinds only for the university layout and Official only for
-- metrouni.edu.bd. The selectors are fixed like the address: other selectors are a new
-- source after a new test.
-- ----------------------------------------------------------------------------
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
  v_mu boolean;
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
  v_mu := v_listing and v_row.config ->> 'reader' = 'mu';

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
      or (v_listing and (p_every_minutes is null or p_every_minutes not in (5, 15, 30, 60)))
      or (v_mu and coalesce(cardinality(p_kinds), 0) = 0)
      or (not v_mu and cardinality(p_kinds) > 0)
      or (not v_listing and p_every_minutes is distinct from v_row.every_minutes)
    then
      raise exception 'ask_mu_invalid_input';
    end if;

    if v_listing and p_trust = 'official' and v_row.url !~ '^https://metrouni\.edu\.bd/' then
      raise exception 'ask_mu_source_official_host';
    end if;

    if exists (select 1 from public.sources where lower(name) = lower(v_name) and id <> p_source) then
      raise exception 'ask_mu_source_name_taken';
    end if;

    v_config := (v_row.config - 'trust' - 'kinds' - 'department') || jsonb_strip_nulls(jsonb_build_object(
      'trust', p_trust,
      'kinds', case when v_mu then to_jsonb(p_kinds) end,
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

-- ----------------------------------------------------------------------------
-- Source health, as in 24a, plus the reader and the selectors for the card and its Settings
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
    archived_by text,
    reader text,
    selectors jsonb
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
    s.archived_at, ab.name::text,
    s.config ->> 'reader',
    s.config -> 'selectors'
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
