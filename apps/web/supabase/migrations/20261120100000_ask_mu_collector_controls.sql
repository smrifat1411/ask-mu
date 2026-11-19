/*
 * Ask MU: collector controls (Batch 23)
 *
 * An admin can ask a collector to run now, set how often it runs, pause it, and send a
 * test alert. Each is a request saved in the database: the collector and the monitor look
 * every 15 seconds, so nothing new listens on the network and a restart loses no click.
 * The collector role still cannot change a setting; it only marks when a run started.
 */

-- ----------------------------------------------------------------------------
-- Sources: how often, the last request, and when the last run started. A source with no
-- interval has no collector of its own (the forwarded ones), so it gets no controls.
-- ----------------------------------------------------------------------------
alter table public.sources
  add column every_minutes integer check (every_minutes >= 5),
  add column fetch_requested_at timestamptz,
  add column run_started_at timestamptz;

comment on column public.sources.every_minutes is 'Minutes between runs. At least 5, so Ask MU stays polite to the university''s site. Null: no collector.';
comment on column public.sources.fetch_requested_at is 'The last Fetch now. The collector runs when this is newer than run_started_at.';
comment on column public.sources.run_started_at is 'When the collector last started a run, whether it then worked or failed.';

update public.sources set every_minutes = 15 where kind = 'website' and name = 'MU Website Notices';
update public.sources set every_minutes = 1440 where kind = 'website' and name = 'MU Page Check';

grant update (run_started_at) on public.sources to ask_mu_collector;

-- ----------------------------------------------------------------------------
-- Alerts: whether the monitor has a bot token and chat (it says so every 15 s; the
-- secrets stay in its environment), and the test alert's request and result.
-- ----------------------------------------------------------------------------
alter table public.app_settings
  add column alerts_ready boolean not null default false,
  add column test_alert_requested_at timestamptz,
  add column test_alert_sent_at timestamptz,
  add column test_alert_error text;

comment on column public.app_settings.alerts_ready is 'The monitor has TELEGRAM_BOT_TOKEN and ALERT_CHAT_ID. Reported by the monitor, never the secrets themselves.';
comment on column public.app_settings.test_alert_error is 'Why the last test alert did not send. Null when it did.';

-- ----------------------------------------------------------------------------
-- Behind: an hour with no success, or two intervals when that is longer, so a source set
-- to run every hour is not behind between its runs. A source's own window still wins.
-- ----------------------------------------------------------------------------
create or replace function public.ask_mu_source_is_behind (p_source public.sources)
  returns boolean
  language sql
  stable
  set search_path = ''
as $$
  select p_source.is_active
    and (p_source.config ->> 'forwarded') is distinct from 'true'
    and (
      p_source.last_success_at is null
      or p_source.last_success_at < now() - coalesce(
        (p_source.config ->> 'behind_after')::interval,
        greatest(interval '1 hour', make_interval(mins => 2 * coalesce(p_source.every_minutes, 0)))
      )
    );
$$;

-- ----------------------------------------------------------------------------
-- Fetch now: admin only, one request a source a minute, audited. A paused source does
-- not fetch: pausing means no runs.
-- ----------------------------------------------------------------------------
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

  if v_row.id is null or v_row.every_minutes is null or not v_row.is_active then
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

grant execute on function public.ask_mu_request_fetch (uuid) to authenticated;

-- ----------------------------------------------------------------------------
-- How often and paused: admin only, audited with what changed. 5, 15, 30 or 60 minutes;
-- a source that runs once a day keeps its day (the page check reads every answer's page).
-- ----------------------------------------------------------------------------
create or replace function public.ask_mu_set_source (p_source uuid, p_every_minutes integer, p_active boolean)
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

  if v_row.id is null or v_row.every_minutes is null or p_active is null
    or (p_every_minutes is distinct from v_row.every_minutes
      and (v_row.every_minutes >= 1440 or p_every_minutes is null or p_every_minutes not in (5, 15, 30, 60)))
  then
    raise exception 'ask_mu_invalid_input';
  end if;

  if p_every_minutes = v_row.every_minutes and p_active = v_row.is_active then
    return;
  end if;

  update public.sources set every_minutes = p_every_minutes, is_active = p_active where id = p_source;

  insert into public.audit_log (actor, action, entity, entity_id, old_value, new_value)
    values ((select auth.uid()), 'source.settings', 'source', v_row.name,
      jsonb_strip_nulls(jsonb_build_object(
        'every_minutes', case when p_every_minutes <> v_row.every_minutes then v_row.every_minutes end,
        'is_active', case when p_active <> v_row.is_active then v_row.is_active end)),
      jsonb_strip_nulls(jsonb_build_object(
        'every_minutes', case when p_every_minutes <> v_row.every_minutes then p_every_minutes end,
        'is_active', case when p_active <> v_row.is_active then p_active end)));
end;
$$;

grant execute on function public.ask_mu_set_source (uuid, integer, boolean) to authenticated;

-- ----------------------------------------------------------------------------
-- Source health, as in 20261110100000_ask_mu_admin.sql, plus the controls' state. The
-- waits are counted here, from the database clock, so a phone's wrong clock cannot
-- change them. Who paused a source comes from the audit log.
-- ----------------------------------------------------------------------------
drop function public.ask_mu_source_health ();

create function public.ask_mu_source_health ()
  returns table (
    id uuid,
    name text,
    kind public.ask_mu_source_kind,
    forwarded boolean,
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
    paused_at timestamptz
  )
  language sql
  stable
  security definer
  set search_path = ''
as $$
  select s.id, s.name, s.kind,
    coalesce(s.config ->> 'forwarded' = 'true', false),
    s.is_active,
    public.ask_mu_source_is_behind(s),
    s.last_success_at, s.last_failure_at, s.last_error,
    case when s.kind = 'website' and s.name = 'MU Page Check'
      then (select count(distinct c.source_url) from public.content c where c.source_checked_at is not null)
      else (select count(*) from public.notice_sources ns where ns.source_id = s.id)
    end,
    s.every_minutes,
    case when s.is_active and s.every_minutes is not null
      then greatest(now(), coalesce(s.run_started_at + make_interval(mins => s.every_minutes), now()))
    end,
    case
      when s.every_minutes is null then null
      when s.fetch_requested_at > coalesce(s.run_started_at, '-infinity') then 'asked'
      -- A run cut off (a deploy restarts the collector) reports neither, so after an hour
      -- it no longer counts as running; the longest run, the page check, takes about 10 minutes
      when s.run_started_at > greatest(coalesce(s.last_success_at, '-infinity'), coalesce(s.last_failure_at, '-infinity'))
        and s.run_started_at > now() - interval '1 hour' then 'running'
    end,
    coalesce(greatest(0, ceil(60 - extract(epoch from now() - s.fetch_requested_at)))::integer, 0),
    p.name, p.created_at
  from public.sources s
  left join lateral (
    select a.name::text as name, l.created_at
    from public.audit_log l
    left join public.accounts a on a.id = l.actor
    where not s.is_active and l.action = 'source.settings' and l.entity_id = s.name
      and l.new_value ->> 'is_active' = 'false'
    order by l.id desc
    limit 1
  ) p on true
  where public.ask_mu_is_admin()
  order by 4, s.every_minutes nulls last, s.name;
$$;

grant execute on function public.ask_mu_source_health () to authenticated;

-- ----------------------------------------------------------------------------
-- Alerts for the Sources page, and the test alert: admin only, once a minute, only when
-- the monitor can send. Audited under Sources.
-- ----------------------------------------------------------------------------
create or replace function public.ask_mu_alert_state ()
  returns table (
    ready boolean,
    test_state text,
    test_sent_at timestamptz,
    test_error text,
    test_wait_seconds integer
  )
  language sql
  stable
  security definer
  set search_path = ''
as $$
  select s.alerts_ready,
    case when s.test_alert_requested_at > coalesce(s.test_alert_sent_at, '-infinity') then 'asked' end,
    s.test_alert_sent_at, s.test_alert_error,
    coalesce(greatest(0, ceil(60 - extract(epoch from now() - s.test_alert_requested_at)))::integer, 0)
  from public.app_settings s
  where public.ask_mu_is_admin();
$$;

grant execute on function public.ask_mu_alert_state () to authenticated;

create or replace function public.ask_mu_request_test_alert ()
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

  select * into v_row from public.app_settings for update;

  if not v_row.alerts_ready then
    raise exception 'ask_mu_invalid_input';
  end if;

  if v_row.test_alert_requested_at > now() - interval '60 seconds' then
    raise exception 'ask_mu_too_soon';
  end if;

  update public.app_settings set test_alert_requested_at = now() where id;

  insert into public.audit_log (actor, action, entity, entity_id, old_value, new_value)
    values ((select auth.uid()), 'source.test_alert', 'app_settings', 'alerts',
      jsonb_build_object('test_alert_requested_at', v_row.test_alert_requested_at),
      jsonb_build_object('test_alert_requested_at', now()));
end;
$$;

grant execute on function public.ask_mu_request_test_alert () to authenticated;

-- The monitor, every 15 s: says whether it can send, and learns whether a test is waiting.
-- After sending it reports the result, so the page never says sent when it was not.
create or replace function public.ask_mu_monitor_tick (p_ready boolean)
  returns boolean
  language sql
  security definer
  set search_path = ''
as $$
  update public.app_settings set alerts_ready = coalesce(p_ready, false) where id
  returning alerts_ready and coalesce(test_alert_requested_at > coalesce(test_alert_sent_at, '-infinity'), false);
$$;

create or replace function public.ask_mu_test_alert_done (p_error text)
  returns void
  language sql
  security definer
  set search_path = ''
as $$
  update public.app_settings set test_alert_sent_at = now(), test_alert_error = left(p_error, 300) where id;
$$;

revoke all on function public.ask_mu_monitor_tick (boolean) from public, anon, authenticated, service_role;
revoke all on function public.ask_mu_test_alert_done (text) from public, anon, authenticated, service_role;
grant execute on function public.ask_mu_monitor_tick (boolean) to ask_mu_collector;
grant execute on function public.ask_mu_test_alert_done (text) to ask_mu_collector;

-- ----------------------------------------------------------------------------
-- The audit filter gets a Sources area. Otherwise as in
-- 20261117100000_ask_mu_learning_from_use.sql.
-- ----------------------------------------------------------------------------
create or replace function public.ask_mu_audit_entries (
  p_before bigint default null,
  p_limit integer default 50,
  p_actor text default null,
  p_area text default null,
  p_from date default null,
  p_to date default null
)
  returns table (
    id bigint,
    created_at timestamptz,
    action text,
    entity text,
    entity_id text,
    actor_name text,
    actor_email text,
    old_value jsonb,
    new_value jsonb,
    total bigint
  )
  language sql
  stable
  security definer
  set search_path = ''
as $$
  select l.id, l.created_at, l.action, l.entity, l.entity_id, a.name::text, a.email::text,
    l.old_value, l.new_value, count(*) over ()
  from public.audit_log l
  left join public.accounts a on a.id = l.actor
  where public.ask_mu_is_admin()
    and (p_before is null or l.id < p_before)
    and (p_actor is null or (p_actor = 'system' and l.actor is null) or l.actor::text = p_actor)
    and (p_area is null or split_part(l.action, '.', 1) = any (
      case p_area
        when 'answers' then array['content']
        when 'notices' then array['notice']
        when 'accounts' then array['profile', 'auth']
        when 'questions' then array['unanswered', 'report', 'question']
        when 'knowledge' then array['knowledge']
        when 'settings' then array['settings']
        when 'sources' then array['source']
        else array[]::text[]
      end
    ))
    and (p_from is null or (l.created_at at time zone 'Asia/Dhaka')::date >= p_from)
    and (p_to is null or (l.created_at at time zone 'Asia/Dhaka')::date <= p_to)
  order by l.id desc
  limit least(greatest(p_limit, 1), 5000);
$$;
