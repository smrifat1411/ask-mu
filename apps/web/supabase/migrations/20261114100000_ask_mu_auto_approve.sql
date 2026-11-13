/*
 * Ask MU: automatic approval (Batch 19)
 *
 * One app-wide rule an admin can turn on: rows the loader writes are approved without a
 * person reading them. Off by default. The loader still gets no write on
 * last_reviewed_at or owner: the database approves, under the admin who turned the rule
 * on, and audits every row. A person's review clears the mark, so a card can say
 * "Approved automatically" rather than "Last reviewed".
 */

-- ----------------------------------------------------------------------------
-- App settings: one row (the boolean key allows only true). Read and written only
-- through the functions below, so no policy and no grant.
-- ----------------------------------------------------------------------------
create table public.app_settings (
  id boolean primary key default true check (id),
  auto_approve_by uuid references auth.users (id) on delete set null,
  auto_approve_since timestamptz
);

comment on table public.app_settings is 'App-wide rules set by an admin. Exactly one row.';
comment on column public.app_settings.auto_approve_by is 'The admin who turned automatic approval on. Null means off; deleting that account turns it off.';
comment on column public.app_settings.auto_approve_since is 'When automatic approval was turned on.';

insert into public.app_settings default values;

alter table public.app_settings enable row level security;
revoke all on public.app_settings from anon, authenticated, service_role;

-- ----------------------------------------------------------------------------
-- The mark on content
-- ----------------------------------------------------------------------------
alter table public.content
  add column auto_approved boolean not null default false,
  add constraint content_auto_approved_is_approved check (not auto_approved or last_reviewed_at is not null);

comment on column public.content.auto_approved is 'Approved by the automatic approval rule, not read by a person. A person''s review clears it.';

grant select (auto_approved) on public.content to anon, authenticated;

-- ----------------------------------------------------------------------------
-- Approve a draft if the rule is on. Only rows written with no signed-in person, which is
-- the loader: a person editing in the app approves their own edit, and drafts that were
-- already waiting stay where they are, because this runs only on a new or changed text.
-- A rejected row stays rejected until its text changes. Incomplete rows stay drafts.
-- ----------------------------------------------------------------------------
create or replace function public.ask_mu_content_auto_approve (p_row public.content)
  returns public.content
  language plpgsql
  security definer
  set search_path = ''
as $$
declare
  v_by uuid := (select auto_approve_by from public.app_settings);
begin
  if v_by is null
    or (select auth.uid()) is not null
    or p_row.last_reviewed_at is not null
    or p_row.rejected_at is not null
    or p_row.title_en is null or p_row.title_bn is null
    or p_row.body_en is null or p_row.body_bn is null
  then
    return p_row;
  end if;

  p_row.last_reviewed_at := now();
  p_row.owner := v_by;
  p_row.needs_review := false;
  p_row.auto_approved := true;

  insert into public.audit_log (actor, action, entity, entity_id, old_value, new_value)
    values (null, 'content.auto_approve', 'content', p_row.key,
      jsonb_build_object('last_reviewed_at', null, 'auto_approved', false),
      jsonb_build_object('last_reviewed_at', p_row.last_reviewed_at, 'auto_approved', true));

  return p_row;
end;
$$;

revoke all on function public.ask_mu_content_auto_approve (public.content) from public, anon, authenticated;

create or replace function public.ask_mu_content_insert_auto_approve ()
  returns trigger
  language plpgsql
  security definer
  set search_path = ''
as $$
begin
  new.auto_approved := false;
  return public.ask_mu_content_auto_approve(new);
end;
$$;

revoke all on function public.ask_mu_content_insert_auto_approve () from public, anon, authenticated;

create trigger content_insert_auto_approve
  before insert on public.content
  for each row execute function public.ask_mu_content_insert_auto_approve ();

-- As in Batch 8, plus: a changed text may be approved again by the rule, and a row that
-- stops being approved loses the mark.
create or replace function public.ask_mu_content_reset_review ()
  returns trigger
  language plpgsql
  security definer
  set search_path = ''
as $$
declare
  v_old jsonb := jsonb_build_object(
    'kind', old.kind, 'topic', old.topic, 'title_en', old.title_en, 'title_bn', old.title_bn,
    'body_en', old.body_en, 'body_bn', old.body_bn, 'tags', old.tags, 'office', old.office,
    'contact', old.contact, 'source_url', old.source_url);
  v_new jsonb := jsonb_build_object(
    'kind', new.kind, 'topic', new.topic, 'title_en', new.title_en, 'title_bn', new.title_bn,
    'body_en', new.body_en, 'body_bn', new.body_bn, 'tags', new.tags, 'office', new.office,
    'contact', new.contact, 'source_url', new.source_url);
  v_old_changed jsonb;
  v_new_changed jsonb;
begin
  if v_old is distinct from v_new then
    select jsonb_object_agg(o.key, o.value) into v_old_changed
      from jsonb_each(v_old) o where v_new -> o.key is distinct from o.value;
    select jsonb_object_agg(n.key, n.value) into v_new_changed
      from jsonb_each(v_new) n where v_old -> n.key is distinct from n.value;

    if old.last_reviewed_at is not null then
      v_old_changed := v_old_changed || jsonb_build_object('last_reviewed_at', old.last_reviewed_at);
      v_new_changed := v_new_changed || jsonb_build_object('last_reviewed_at', null);
    end if;

    insert into public.audit_log (actor, action, entity, entity_id, old_value, new_value)
      values ((select auth.uid()), 'content.change', 'content', new.key, v_old_changed, v_new_changed);

    new.last_reviewed_at := null;
    new.owner := null;
    new.embedding_en := null;
    new.embedding_bn := null;
    new.rejected_at := null;
    new.auto_approved := false;

    new := public.ask_mu_content_auto_approve(new);
  end if;

  -- A hash of the old page means nothing for a new one, and would flag it on the next check
  if new.source_url is distinct from old.source_url then
    new.source_hash := null;
  end if;

  if new.owner is null then
    new.last_reviewed_at := null;
  end if;

  if new.last_reviewed_at is null then
    new.auto_approved := false;
  end if;

  return new;
end;
$$;

-- As in Batch 8, plus: a person has now read it, so the mark goes
create or replace function public.ask_mu_review_content (p_key text)
  returns void
  language plpgsql
  security definer
  set search_path = ''
as $$
declare
  v_row public.content := public.ask_mu_lock_content_for_review(p_key);
begin
  update public.content
    set last_reviewed_at = now(), owner = (select auth.uid()), needs_review = false,
      rejected_at = null, auto_approved = false
    where key = p_key;

  insert into public.audit_log (actor, action, entity, entity_id, old_value, new_value)
    values ((select auth.uid()), 'content.review', 'content', p_key,
      jsonb_build_object('last_reviewed_at', v_row.last_reviewed_at, 'needs_review', v_row.needs_review,
        'rejected_at', v_row.rejected_at, 'auto_approved', v_row.auto_approved),
      jsonb_build_object('last_reviewed_at', now(), 'needs_review', false, 'rejected_at', null,
        'auto_approved', false));
exception
  when check_violation then
    raise exception 'ask_mu_invalid_input';
end;
$$;

-- ----------------------------------------------------------------------------
-- Turning the rule on or off: admin only, audited. Setting it to what it already is
-- changes nothing and leaves no entry.
-- ----------------------------------------------------------------------------
create or replace function public.ask_mu_set_auto_approve (p_on boolean)
  returns void
  language plpgsql
  security definer
  set search_path = ''
as $$
declare
  v_was boolean;
begin
  if public.ask_mu_is_admin() is not true then
    raise exception 'ask_mu_not_allowed';
  end if;

  if p_on is null then
    raise exception 'ask_mu_invalid_input';
  end if;

  select auto_approve_by is not null into v_was from public.app_settings for update;

  if v_was = p_on then
    return;
  end if;

  -- The where names the one row: the API's safe-update rule refuses an update without one
  update public.app_settings set
    auto_approve_by = case when p_on then (select auth.uid()) end,
    auto_approve_since = case when p_on then now() end
  where id;

  insert into public.audit_log (actor, action, entity, entity_id, old_value, new_value)
    values ((select auth.uid()), 'settings.auto_approve', 'app_settings', 'auto_approve',
      jsonb_build_object('auto_approve', v_was), jsonb_build_object('auto_approve', p_on));
end;
$$;

grant execute on function public.ask_mu_set_auto_approve (boolean) to authenticated;

-- For App settings and Review's line: whether it is on, who turned it on and when, and how
-- many approved rows no person has read yet. Office staff see it too, on Review.
create or replace function public.ask_mu_auto_approve_state ()
  returns table (
    is_on boolean,
    by_name text,
    since timestamptz,
    approved_count bigint
  )
  language sql
  stable
  security definer
  set search_path = ''
as $$
  select s.auto_approve_by is not null,
    case when s.auto_approve_by is not null then a.name::text end,
    case when s.auto_approve_by is not null then s.auto_approve_since end,
    (select count(*) from public.content c where c.auto_approved)
  from public.app_settings s
  left join public.accounts a on a.id = s.auto_approve_by
  where coalesce(public.ask_mu_my_role() in ('staff', 'admin'), false);
$$;

grant execute on function public.ask_mu_auto_approve_state () to authenticated;

-- ----------------------------------------------------------------------------
-- Search returns the mark, so the chat's card can say how the row was approved.
-- Otherwise as in 20261111120000_ask_mu_search_departments.sql.
-- ----------------------------------------------------------------------------
drop function public.ask_mu_search_content (extensions.vector, text, integer, text);

create function public.ask_mu_search_content (
  p_vector extensions.vector,
  p_topic text default null,
  p_limit integer default 3,
  p_query text default null
)
  returns table (
    key text,
    kind public.ask_mu_content_kind,
    topic text,
    title_en text,
    title_bn text,
    body_en text,
    body_bn text,
    office text,
    contact text,
    source_url text,
    needs_review boolean,
    last_reviewed_at timestamptz,
    auto_approved boolean,
    score double precision
  )
  language sql
  stable
  set search_path = ''
as $$
  with named as (
    select public.ask_mu_name_key(name) as name
    from public.ask_mu_department_names() d, unnest(d.names) as name
    where d.office in (select public.ask_mu_departments_in(p_query))
  )
  select c.key, c.kind, c.topic, c.title_en, c.title_bn, c.body_en, c.body_bn, c.office,
    c.contact, c.source_url, c.needs_review, c.last_reviewed_at, c.auto_approved, m.score
  from public.content c
  cross join lateral (
    -- least skips a null, so a row missing one vector still scores on the other
    select 1 - least(
      c.embedding_en operator(extensions.<=>) p_vector,
      c.embedding_bn operator(extensions.<=>) p_vector
    ) + case when exists (
      select 1 from named
      where extensions.strict_word_similarity(named.name, public.ask_mu_name_key(c.search_text)) = 1
    ) then 0.05 else 0 end as score
  ) m
  where c.last_reviewed_at is not null
    and m.score is not null
    and (p_topic is null or c.topic is null or c.topic = p_topic)
  order by m.score desc, c.key
  limit p_limit;
$$;

grant execute on function public.ask_mu_search_content (extensions.vector, text, integer, text) to service_role;

drop function public.ask_mu_search_directory (text, integer);

create function public.ask_mu_search_directory (
  p_query text,
  p_limit integer default 5
)
  returns table (
    key text,
    kind public.ask_mu_content_kind,
    topic text,
    title_en text,
    title_bn text,
    body_en text,
    body_bn text,
    office text,
    contact text,
    source_url text,
    needs_review boolean,
    last_reviewed_at timestamptz,
    auto_approved boolean,
    score double precision
  )
  language sql
  stable
  set search_path = ''
as $$
  with named as (select public.ask_mu_departments_in(p_query) as office)
  select c.key, c.kind, c.topic, c.title_en, c.title_bn, c.body_en, c.body_bn, c.office,
    c.contact, c.source_url, c.needs_review, c.last_reviewed_at, c.auto_approved, m.score
  from public.content c
  cross join lateral (
    select coalesce(sum(w.hit), 0)::double precision
      + case when c.office in (select office from named) then 0.5 else 0 end as score
    from (
      select word, extensions.strict_word_similarity(
        word,
        public.ask_mu_name_key(concat_ws(' ', c.title_en, c.title_bn, array_to_string(c.tags, ' ')))
      ) as hit
      from regexp_split_to_table(public.ask_mu_name_key(p_query), '\s+') as word
    ) w
    where (w.hit >= 0.33 and char_length(w.word) >= 4)
      or (w.hit = 1 and char_length(w.word) = 3)
  ) m
  where c.kind = 'directory'
    and c.last_reviewed_at is not null
    and m.score > 0
  order by m.score desc, c.title_en
  limit p_limit;
$$;

grant execute on function public.ask_mu_search_directory (text, integer) to service_role;
