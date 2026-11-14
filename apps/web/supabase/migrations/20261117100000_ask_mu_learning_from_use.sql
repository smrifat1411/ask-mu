/*
 * Ask MU: learning from use (Batch 19c)
 *
 * Nothing is learned from people as fact. What is learned is how they ask, and only
 * through an admin, as data, not weights:
 *
 * - chat_questions: every question for 90 days (the owner's choice, 2026-11-14), masked by
 *   the server as the other chat logs are, with no account, address, role, department or
 *   batch, and no id shared with chat_events. Admins read rows here; chat_events stays
 *   unreadable row by row, so an admin cannot put a question beside a group.
 * - chat_votes: "Helpful?" under an answer, counted only (no text), one year.
 * - chat_reports gains why (missed or wrong) and a masked note: a 👎 is a report.
 * - taught_questions: an admin links a question to its row. The question is kept with the
 *   row as an extra search vector, so a question close to it gets that row at once.
 */

-- ----------------------------------------------------------------------------
-- The question log
-- ----------------------------------------------------------------------------
create table public.chat_questions (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  message text not null,
  language text check (language in ('english', 'bangla', 'banglish')),
  topic text,
  outcome text not null check (
    outcome in ('answered', 'unsure', 'not_yet', 'declined', 'personal', 'service_down')
  ),
  content_key text
);

comment on table public.chat_questions is 'Every question for 90 days, masked, with no identity and nothing to join it to chat_events. Greetings and refused messages are not kept.';

create index ix_chat_questions_created_at on public.chat_questions (created_at desc);

alter table public.chat_questions enable row level security;
revoke all on public.chat_questions from anon, authenticated, service_role;
grant insert on public.chat_questions to service_role;
grant select on public.chat_questions to authenticated, service_role;

create policy chat_questions_admin_read on public.chat_questions
  for select to authenticated using (public.ask_mu_is_admin());

-- ----------------------------------------------------------------------------
-- Votes: no text, nobody reads them yet (analytics of votes waits until asked)
-- ----------------------------------------------------------------------------
create table public.chat_votes (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  helpful boolean not null,
  content_key text not null
);

comment on table public.chat_votes is 'Helpful or not, per answer row. No text, no identity. Deleted after 1 year.';

alter table public.chat_votes enable row level security;
revoke all on public.chat_votes from anon, authenticated, service_role;
grant insert on public.chat_votes to service_role;

-- ----------------------------------------------------------------------------
-- Reports say why. The ones from before were "Wrong answer", so they are 'wrong'.
-- ----------------------------------------------------------------------------
alter table public.chat_reports
  add column reason text not null default 'wrong' check (reason in ('missed', 'wrong')),
  add column note text check (char_length(note) <= 500);

alter table public.chat_reports alter column reason drop default;

comment on column public.chat_reports.reason is 'missed: it did not answer the question; wrong: the information is wrong.';
comment on column public.chat_reports.note is 'What the person added, masked by the server.';

-- ----------------------------------------------------------------------------
-- Unanswered questions get a state, because a row taught from one may have no topic
-- (an upload). The topics given before were the admin's answer to them.
-- ----------------------------------------------------------------------------
alter table public.chat_unanswered
  add column status text not null default 'open' check (status in ('open', 'taught', 'dismissed'));

update public.chat_unanswered
  set status = case when assigned_topic = 'out_of_scope' then 'dismissed' else 'taught' end
  where assigned_topic is not null;

-- ----------------------------------------------------------------------------
-- Taught questions. Admin read; written only by the definer functions below, which audit.
-- departments holds the departments the question names, so "eee er fee" never takes the
-- row taught for "cse er fee" (0.985 apart, measure_taught.py).
-- ----------------------------------------------------------------------------
create table public.taught_questions (
  id uuid primary key default extensions.uuid_generate_v4 (),
  created_at timestamptz not null default now(),
  question text not null,
  content_key text not null references public.content (key) on delete cascade on update cascade,
  embedding extensions.vector(384) not null,
  departments text[] not null default '{}',
  unanswered_id uuid references public.chat_unanswered (id) on delete set null,
  report_id uuid references public.chat_reports (id) on delete set null,
  taught_by uuid references public.accounts (id) on delete set null
);

comment on table public.taught_questions is 'A masked question an admin linked to its row. Kept until removed or the row goes.';
comment on column public.taught_questions.embedding is 'The question embedded as a query, as a new question is.';

create index ix_taught_questions_content_key on public.taught_questions (content_key);

alter table public.taught_questions enable row level security;
revoke all on public.taught_questions from anon, authenticated, service_role;
grant select (id, created_at, question, content_key, unanswered_id, report_id, taught_by)
  on public.taught_questions to authenticated;

create policy taught_questions_admin_read on public.taught_questions
  for select to authenticated using (public.ask_mu_is_admin());

-- ----------------------------------------------------------------------------
-- Teach: p_source is where the question comes from (unanswered, report or log), and the
-- question is read from there, so only a stored, masked question is ever taught. The
-- web server embeds that same text and sends the vector.
-- ----------------------------------------------------------------------------
create or replace function public.ask_mu_teach (
  p_source text,
  p_id text,
  p_content_key text,
  p_vector extensions.vector
)
  returns uuid
  language plpgsql
  security definer
  set search_path = ''
as $$
declare
  v_question text;
  v_topic text;
  v_id uuid;
begin
  if public.ask_mu_is_admin() is not true then
    raise exception 'ask_mu_not_allowed';
  end if;

  select topic into v_topic
    from public.content
    where key = p_content_key and last_reviewed_at is not null;

  if not found or p_vector is null then
    raise exception 'ask_mu_invalid_input';
  end if;

  if p_source = 'unanswered' then
    select message into v_question from public.chat_unanswered where id = p_id::uuid for update;
  elsif p_source = 'report' then
    select message into v_question from public.chat_reports where id = p_id::uuid for update;
  elsif p_source = 'log' then
    select message into v_question from public.chat_questions where id = p_id::bigint;
  end if;

  if v_question is null then
    raise exception 'ask_mu_invalid_input';
  end if;

  insert into public.taught_questions (
    question, content_key, embedding, departments, unanswered_id, report_id, taught_by
  ) values (
    v_question,
    p_content_key,
    p_vector,
    array(select public.ask_mu_departments_in(v_question) order by 1),
    case when p_source = 'unanswered' then p_id::uuid end,
    case when p_source = 'report' then p_id::uuid end,
    (select auth.uid())
  )
  returning id into v_id;

  -- The row's topic is the question's label for training; an upload has none
  if p_source = 'unanswered' then
    update public.chat_unanswered
      set status = 'taught', assigned_topic = v_topic
      where id = p_id::uuid;
  elsif p_source = 'report' then
    update public.chat_reports set status = 'fixed' where id = p_id::uuid;
  end if;

  insert into public.audit_log (actor, action, entity, entity_id, old_value, new_value)
    values ((select auth.uid()), 'question.teach', 'taught_questions', v_id::text, null,
      jsonb_build_object('content_key', p_content_key, 'from', p_source));

  return v_id;
exception
  when invalid_text_representation then
    raise exception 'ask_mu_invalid_input';
end;
$$;

revoke all on function public.ask_mu_teach (text, text, text, extensions.vector) from public, anon;
grant execute on function public.ask_mu_teach (text, text, text, extensions.vector) to authenticated;

-- Undo: the question is searched as before, and what it came from is open again
create or replace function public.ask_mu_untaught (p_id uuid)
  returns void
  language plpgsql
  security definer
  set search_path = ''
as $$
declare
  v_row public.taught_questions;
begin
  if public.ask_mu_is_admin() is not true then
    raise exception 'ask_mu_not_allowed';
  end if;

  delete from public.taught_questions where id = p_id returning * into v_row;

  if v_row.id is null then
    raise exception 'ask_mu_invalid_input';
  end if;

  update public.chat_unanswered
    set status = 'open', assigned_topic = null
    where id = v_row.unanswered_id;

  update public.chat_reports set status = 'open' where id = v_row.report_id;

  insert into public.audit_log (actor, action, entity, entity_id, old_value, new_value)
    values ((select auth.uid()), 'question.untaught', 'taught_questions', p_id::text,
      jsonb_build_object('content_key', v_row.content_key), null);
end;
$$;

revoke all on function public.ask_mu_untaught (uuid) from public, anon;
grant execute on function public.ask_mu_untaught (uuid) to authenticated;

-- "Not a university question": out of scope is its label for training
drop function public.ask_mu_assign_unanswered (uuid, text);

create or replace function public.ask_mu_dismiss_unanswered (p_id uuid)
  returns void
  language plpgsql
  security definer
  set search_path = ''
as $$
begin
  if public.ask_mu_is_admin() is not true then
    raise exception 'ask_mu_not_allowed';
  end if;

  update public.chat_unanswered
    set status = 'dismissed', assigned_topic = 'out_of_scope'
    where id = p_id and status = 'open';

  if not found then
    raise exception 'ask_mu_invalid_input';
  end if;

  insert into public.audit_log (actor, action, entity, entity_id, old_value, new_value)
    values ((select auth.uid()), 'unanswered.dismiss', 'chat_unanswered', p_id::text,
      null, jsonb_build_object('assigned_topic', 'out_of_scope'));
end;
$$;

revoke all on function public.ask_mu_dismiss_unanswered (uuid) from public, anon;
grant execute on function public.ask_mu_dismiss_unanswered (uuid) to authenticated;

-- ----------------------------------------------------------------------------
-- The chat's lookup: the closest taught question that names the same departments, with
-- its question so the chat can check the level too. The chat decides on the score.
-- ----------------------------------------------------------------------------
create or replace function public.ask_mu_taught_match (p_vector extensions.vector, p_query text)
  returns table (content_key text, question text, score double precision)
  language sql
  stable
  set search_path = ''
as $$
  select t.content_key, t.question, 1 - (t.embedding operator(extensions.<=>) p_vector)
  from public.taught_questions t
  join public.content c on c.key = t.content_key and c.last_reviewed_at is not null
  where t.departments = array(select public.ask_mu_departments_in(p_query) order by 1)
  order by t.embedding operator(extensions.<=>) p_vector, t.created_at desc
  limit 1;
$$;

revoke all on function public.ask_mu_taught_match (extensions.vector, text) from public, anon, authenticated;
grant execute on function public.ask_mu_taught_match (extensions.vector, text) to service_role;
grant select on public.taught_questions to service_role;

-- ----------------------------------------------------------------------------
-- The daily purge: the log after 90 days, votes after a year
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
  ), questions as (
    delete from public.chat_questions where created_at < now() - interval '90 days' returning 1
  ), votes as (
    delete from public.chat_votes where created_at < now() - interval '1 year' returning 1
  ), salts as (
    delete from public.chat_event_salts where day < (now() at time zone 'Asia/Dhaka')::date returning 1
  )
  select (select count(*) from unanswered) + (select count(*) from reports)
    + (select count(*) from events) + (select count(*) from questions)
    + (select count(*) from votes);
$$;

revoke execute on function public.ask_mu_purge_chat_logs () from public, anon, authenticated, service_role;
grant execute on function public.ask_mu_purge_chat_logs () to ask_mu_collector;

-- ----------------------------------------------------------------------------
-- The audit filter's "Questions" area covers teaching too. Otherwise as in
-- 20261116100000_ask_mu_chat_events.sql.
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
        else array[]::text[]
      end
    ))
    and (p_from is null or (l.created_at at time zone 'Asia/Dhaka')::date >= p_from)
    and (p_to is null or (l.created_at at time zone 'Asia/Dhaka')::date <= p_to)
  order by l.id desc
  limit least(greatest(p_limit, 1), 5000);
$$;
