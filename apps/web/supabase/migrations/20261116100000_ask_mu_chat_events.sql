/*
 * Ask MU: analytics without surveillance (Batch 21)
 *
 * One append-only event per chat reply, with no message text and no account: the asker is
 * a pseudonym that changes every Dhaka day, hashed with a salt that is deleted the next
 * day, so "people" can be counted per day and never traced back. Admins read aggregates
 * only, through ask_mu_analytics, which folds any group of fewer than 5 accounts into
 * "smaller", here in the database, so no screen or export can get around it.
 *
 * The audit log gains filters (who, area, dates) and a bigger page for its CSV export.
 */

-- ----------------------------------------------------------------------------
-- Events. No direct read or write for anyone: one function writes, one function reads.
-- ----------------------------------------------------------------------------
create table public.chat_events (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  channel text not null check (channel in ('app', 'widget')),
  asker text not null,
  signed_in boolean not null,
  role public.ask_mu_role,
  department public.ask_mu_department,
  batch text,
  language text check (language in ('english', 'bangla', 'banglish')),
  topic text,
  outcome text not null check (
    outcome in ('answered', 'unsure', 'not_yet', 'declined', 'small_talk', 'refused', 'service_down')
  ),
  content_key text,
  ms integer not null check (ms >= 0)
);

comment on table public.chat_events is 'One row per chat reply: no message text, no account, no address. Deleted after 1 year.';
comment on column public.chat_events.asker is 'sha256 of the day''s salt and the sender. The salt is deleted the next day, so it links one day''s rows only.';
comment on column public.chat_events.role is 'The asker''s role, department and batch, only when their account is approved.';

create index ix_chat_events_created_at on public.chat_events (created_at);

alter table public.chat_events enable row level security;
revoke all on public.chat_events from anon, authenticated, service_role;

-- One salt per Dhaka day. Nobody can read it: only the logger uses it, and it goes the
-- next day (in the logger and in the daily purge).
create table public.chat_event_salts (
  day date primary key,
  salt text not null
);

alter table public.chat_event_salts enable row level security;
revoke all on public.chat_event_salts from anon, authenticated, service_role;

-- ----------------------------------------------------------------------------
-- The web server logs a reply after sending it. p_sender is the rate limiter's key:
-- "user:<id>" or the guest's network, which is hashed here and never stored.
-- ----------------------------------------------------------------------------
create or replace function public.ask_mu_log_chat_event (
  p_sender text,
  p_account uuid,
  p_channel text,
  p_language text,
  p_topic text,
  p_outcome text,
  p_content_key text,
  p_ms integer
)
  returns void
  language plpgsql
  security definer
  set search_path = ''
as $$
declare
  v_day date := (now() at time zone 'Asia/Dhaka')::date;
  v_salt text;
  v_profile public.ask_mu_profiles;
begin
  delete from public.chat_event_salts where day < v_day;

  insert into public.chat_event_salts (day, salt)
    values (v_day, gen_random_uuid()::text)
    on conflict (day) do nothing;

  select salt into v_salt from public.chat_event_salts where day = v_day;

  if p_account is not null then
    select * into v_profile
      from public.ask_mu_profiles
      where account_id = p_account and status = 'approved';
  end if;

  insert into public.chat_events (
    channel, asker, signed_in, role, department, batch, language, topic, outcome, content_key, ms
  ) values (
    p_channel,
    encode(sha256(convert_to(v_salt || p_sender, 'UTF8')), 'hex'),
    p_account is not null,
    v_profile.role,
    v_profile.department,
    v_profile.batch,
    p_language,
    p_topic,
    p_outcome,
    p_content_key,
    greatest(p_ms, 0)
  );
end;
$$;

revoke all on function public.ask_mu_log_chat_event (text, uuid, text, text, text, text, text, integer) from public, anon, authenticated;
grant execute on function public.ask_mu_log_chat_event (text, uuid, text, text, text, text, text, integer) to service_role;

-- ----------------------------------------------------------------------------
-- Analytics for the admin: aggregates only.
--
-- The range is today and the p_days - 1 Dhaka days before it; the previous range is the
-- same length right before it, so the two compare fairly. "before" is null when no event
-- is older than the range (counting had not started).
--
-- Groups (k = 5): a group's size is its number of accounts, not of askers, so a group
-- shows only when at least 5 people could have asked. Groups under 5 fold into
-- "smaller"; if those cover fewer than 5 accounts, the next smallest groups fold in too
-- until they reach 5, so a hidden group can never be worked out by subtracting. With
-- fewer than 5 accounts in all, neither the split nor any group is returned.
-- ----------------------------------------------------------------------------
create or replace function public.ask_mu_analytics (p_days integer)
  returns jsonb
  language plpgsql
  stable
  security definer
  set search_path = ''
as $$
declare
  v_to timestamptz := now();
  v_from timestamptz;
  v_prev timestamptz;
  v_accounts bigint;
  v_started boolean;
  v_result jsonb;
begin
  if public.ask_mu_is_admin() is not true then
    raise exception 'Only an admin can read analytics' using errcode = '42501';
  end if;

  if p_days is null or p_days not in (7, 30, 90) then
    raise exception 'The range is 7, 30 or 90 days' using errcode = '22023';
  end if;

  v_from := (((now() at time zone 'Asia/Dhaka')::date - (p_days - 1))::timestamp at time zone 'Asia/Dhaka');
  v_prev := v_from - (v_to - v_from);
  v_accounts := (select count(*) from public.ask_mu_profiles);
  v_started := exists (select 1 from public.chat_events where created_at < v_from);

  with ev as (
    select * from public.chat_events where created_at >= v_prev and created_at <= v_to
  ),
  cur as (
    select * from ev where created_at >= v_from
  ),
  heads as (
    select (created_at >= v_from) as is_now,
      count(*) as questions,
      count(*) filter (where outcome = 'answered') as answered,
      count(*) filter (where outcome in ('answered', 'unsure', 'not_yet', 'service_down')) as asked,
      count(distinct asker) as people,
      percentile_cont(0.5) within group (order by ms) filter (where outcome <> 'refused') as median_ms
    from ev
    group by 1
  ),
  days as (
    select d::date as day,
      count(c.id) filter (where c.outcome = 'answered') as answered,
      count(c.id) filter (where c.outcome in ('unsure', 'not_yet', 'service_down')) as missed,
      count(c.id) filter (where c.outcome in ('declined', 'small_talk', 'refused')) as other
    from generate_series(
      (v_from at time zone 'Asia/Dhaka')::date::timestamp,
      (v_to at time zone 'Asia/Dhaka')::date::timestamp,
      interval '1 day'
    ) d
    left join cur c on (c.created_at at time zone 'Asia/Dhaka')::date = d::date
    group by 1
  ),
  misses as (
    select topic,
      count(*) filter (where outcome = 'unsure') as unsure,
      count(*) filter (where outcome = 'not_yet') as not_yet
    from cur
    where outcome in ('unsure', 'not_yet')
    group by topic
    order by count(*) desc, topic
    limit 5
  ),
  grp as (
    select 'role' as dimension, coalesce(role::text, 'unapproved') as key, outcome
      from cur where signed_in
    union all
    select 'department', coalesce(department::text, 'none'), outcome
      from cur where signed_in
    union all
    select 'batch', department::text || ' ' || batch, outcome
      from cur where signed_in and department is not null and batch is not null
  ),
  pop as (
    select 'role' as dimension,
        case when status = 'approved' then role::text else 'unapproved' end as key,
        count(*) as accounts
      from public.ask_mu_profiles group by 1, 2
    union all
    select 'department',
        case when status = 'approved' then coalesce(department::text, 'none') else 'none' end,
        count(*)
      from public.ask_mu_profiles group by 1, 2
    union all
    select 'batch', department::text || ' ' || batch, count(*)
      from public.ask_mu_profiles
      where status = 'approved' and department is not null and batch is not null
      group by 1, 2
  ),
  sized as (
    select g.dimension, g.key,
      count(*) as questions,
      count(*) filter (where g.outcome = 'answered') as answered,
      count(*) filter (where g.outcome in ('answered', 'unsure', 'not_yet', 'service_down')) as asked,
      coalesce(max(p.accounts), 0) as accounts
    from grp g
    left join pop p on p.dimension = g.dimension and p.key = g.key
    group by g.dimension, g.key
  ),
  ordered as (
    select *,
      sum(accounts) over (partition by dimension order by accounts, key rows unbounded preceding) - accounts as below,
      bool_or(accounts < 5) over (partition by dimension) as any_small
    from sized
  ),
  folded as (
    select dimension,
      case when any_small and (accounts < 5 or below < 5) then 'smaller' else key end as key,
      sum(questions) as questions,
      sum(answered) as answered,
      sum(asked) as asked,
      sum(accounts) as accounts
    from ordered
    group by 1, 2
  ),
  top_rows as (
    select c.content_key as key, max(k.title_en) as title_en, max(k.title_bn) as title_bn, count(*) as answers
    from cur c
    left join public.content k on k.key = c.content_key
    where c.outcome = 'answered' and c.content_key is not null
    group by c.content_key
    order by count(*) desc, c.content_key
    limit 5
  )
  select jsonb_build_object(
    'from', v_from,
    'to', v_to,
    'now', coalesce(
      (select to_jsonb(h) - 'is_now' from heads h where h.is_now),
      jsonb_build_object('questions', 0, 'answered', 0, 'asked', 0, 'people', 0, 'median_ms', null)
    ),
    'before', case when v_started then coalesce(
      (select to_jsonb(h) - 'is_now' from heads h where not h.is_now),
      jsonb_build_object('questions', 0, 'answered', 0, 'asked', 0, 'people', 0, 'median_ms', null)
    ) end,
    'days', (select coalesce(jsonb_agg(to_jsonb(d) order by d.day), '[]') from days d),
    'misses', (select coalesce(jsonb_agg(to_jsonb(m)), '[]') from misses m),
    'down', (select count(*) from cur where outcome = 'service_down'),
    'accounts', v_accounts,
    'audience', case when v_accounts >= 5 then jsonb_build_object(
      'guest', (select jsonb_build_object('questions', count(*), 'people', count(distinct asker)) from cur where not signed_in),
      'signed_in', (select jsonb_build_object('questions', count(*), 'people', count(distinct asker)) from cur where signed_in)
    ) end,
    'groups', case when v_accounts >= 5 then (
      select coalesce(jsonb_agg(jsonb_build_object(
          'dimension', f.dimension, 'key', f.key, 'questions', f.questions,
          'answered', f.answered, 'asked', f.asked
        ) order by f.dimension, f.key = 'smaller', f.questions desc, f.key), '[]')
      from folded f
      where f.accounts >= 5
    ) else '[]' end,
    'rows', (select coalesce(jsonb_agg(to_jsonb(r) order by r.answers desc, r.key), '[]') from top_rows r),
    'reports_open', (select count(*) from public.chat_reports where status = 'open'),
    'drafts', (select count(*) from public.content where last_reviewed_at is null and rejected_at is null)
  ) into v_result;

  return v_result;
end;
$$;

revoke all on function public.ask_mu_analytics (integer) from public, anon;
grant execute on function public.ask_mu_analytics (integer) to authenticated;

-- ----------------------------------------------------------------------------
-- Audit log: filters, and up to 5,000 rows for the CSV export. p_actor is an account id,
-- or 'system' for the loader and the database's own entries (no actor). total is how many
-- entries match, before the page cuts them.
-- ----------------------------------------------------------------------------
drop function public.ask_mu_audit_entries (bigint, integer);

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
        when 'questions' then array['unanswered', 'report']
        when 'knowledge' then array['knowledge']
        when 'settings' then array['settings']
        else array[]::text[]
      end
    ))
    and (p_from is null or (l.created_at at time zone 'Asia/Dhaka')::date >= p_from)
    and (p_to is null or (l.created_at at time zone 'Asia/Dhaka')::date <= p_to)
  order by l.id desc
  limit least(greatest(p_limit, 1), 5000);
$$;

revoke all on function public.ask_mu_audit_entries (bigint, integer, text, text, date, date) from public, anon;
grant execute on function public.ask_mu_audit_entries (bigint, integer, text, text, date, date) to authenticated;

-- Everyone who appears in the audit log, for the "Who" filter
create or replace function public.ask_mu_audit_actors ()
  returns table (id uuid, name text, email text)
  language sql
  stable
  security definer
  set search_path = ''
as $$
  select a.id, a.name::text, a.email::text
  from public.accounts a
  where public.ask_mu_is_admin()
    and exists (select 1 from public.audit_log l where l.actor = a.id)
  order by a.name, a.email;
$$;

revoke all on function public.ask_mu_audit_actors () from public, anon;
grant execute on function public.ask_mu_audit_actors () to authenticated;

-- ----------------------------------------------------------------------------
-- The daily purge: events after 1 year, like the other chat logs, and yesterday's salt.
-- ----------------------------------------------------------------------------
create or replace function public.ask_mu_purge_chat_logs ()
  returns bigint
  language sql
  security definer
  set search_path = ''
as $$
  with unanswered as (
    delete from public.chat_unanswered where created_at < now() - interval '1 year' returning 1
  ), reports as (
    delete from public.chat_reports where created_at < now() - interval '1 year' returning 1
  ), events as (
    delete from public.chat_events where created_at < now() - interval '1 year' returning 1
  ), salts as (
    delete from public.chat_event_salts where day < (now() at time zone 'Asia/Dhaka')::date returning 1
  )
  select (select count(*) from unanswered) + (select count(*) from reports) + (select count(*) from events);
$$;

revoke execute on function public.ask_mu_purge_chat_logs () from public, anon, authenticated, service_role;
grant execute on function public.ask_mu_purge_chat_logs () to ask_mu_collector;
