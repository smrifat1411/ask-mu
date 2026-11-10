/*
 * Ask MU: admin pages, review queue, audit and privacy (Batch 8)
 *
 * Office staff review the content of their own office. The review queue approves, edits
 * and rejects content, and verifies or rejects Unverified notices. Every change a reader
 * can see lands in audit_log, whoever made it. Admin pages read through definer functions
 * that check the role inside, because accounts RLS hides other people's names.
 */

-- ----------------------------------------------------------------------------
-- Columns
-- ----------------------------------------------------------------------------
alter table public.ask_mu_profiles
  add column office text check (char_length(office) between 1 and 200),
  add column consented_at timestamptz;

comment on column public.ask_mu_profiles.office is 'Office staff only: the office whose content they review, matched against content.office. Set by admin.';
comment on column public.ask_mu_profiles.consented_at is 'When the person agreed to the privacy notice, at onboarding (NFR-PRV-01).';

alter table public.content
  add column rejected_at timestamptz,
  add column edited_at timestamptz;

comment on column public.content.rejected_at is 'A reviewer rejected this text. The row stays a draft and leaves the queue until its text changes.';
comment on column public.content.edited_at is 'Edited in the app. The loader stops overwriting this row, so the next run cannot undo the edit.';

grant select (rejected_at, edited_at) on public.content to authenticated;
grant select (edited_at) on public.content to ask_mu_collector;

-- Assigned by admin, and the only user data that may later enter training (AI-GEN-05)
alter table public.chat_unanswered
  add column assigned_topic text check (assigned_topic in (
    'routine_today', 'next_class', 'class_room', 'teacher_schedule', 'free_room',
    'exam_date', 'exam_seat', 'academic_calendar', 'next_bus', 'live_bus', 'bus_route',
    'latest_notice', 'notice_search', 'programmes', 'eligibility', 'fees', 'scholarship',
    'admission_steps', 'admission_deadline', 'certificate', 'transcript', 'one_stop',
    'library', 'career', 'find_teacher', 'find_office', 'greeting', 'thanks',
    'bot_identity', 'out_of_scope'
  ));

alter table public.chat_reports
  add column status text not null default 'open' check (status in ('open', 'fixed', 'dismissed'));

-- ----------------------------------------------------------------------------
-- Content changes are audited where they happen, so the loader, the page check and the
-- app all leave a record. Definer, because the collector has no right to write audit_log.
-- Only the changed fields go in, so a fixed comma does not copy the whole row.
-- A changed row also leaves the rejected state: it is new text, so it needs a new look.
-- ----------------------------------------------------------------------------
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
  end if;

  -- A hash of the old page means nothing for a new one, and would flag it on the next check
  if new.source_url is distinct from old.source_url then
    new.source_hash := null;
  end if;

  if new.owner is null then
    new.last_reviewed_at := null;
  end if;

  return new;
end;
$$;

revoke all on function public.ask_mu_content_reset_review () from public, anon, authenticated;

-- ----------------------------------------------------------------------------
-- Who reviews content (FR-ADM-02, FR-ADM-03). The one place this rule lives.
-- Admin: any row. Office staff: rows whose office is theirs. A row with no office is
-- admin only. Teachers read drafts through RLS but review none.
-- ----------------------------------------------------------------------------
create or replace function public.ask_mu_can_review_content (p_office text)
  returns boolean
  language sql
  stable
  security definer
  set search_path = ''
as $$
  select public.ask_mu_is_admin() or coalesce(
    public.ask_mu_my_role() = 'staff'
      and p_office = (select office from public.ask_mu_profiles where account_id = (select auth.uid())),
    false
  );
$$;

grant execute on function public.ask_mu_can_review_content (text) to authenticated;

-- Locks the row and checks the caller may review it. Raises, so callers only go on.
create or replace function public.ask_mu_lock_content_for_review (p_key text)
  returns public.content
  language plpgsql
  security definer
  set search_path = ''
as $$
declare
  v_row public.content;
begin
  if coalesce(public.ask_mu_my_role() in ('staff', 'admin'), false) is not true then
    raise exception 'ask_mu_not_allowed';
  end if;

  select * into v_row from public.content where key = p_key for update;

  if not found then
    raise exception 'ask_mu_invalid_input';
  end if;

  if public.ask_mu_can_review_content(v_row.office) is not true then
    raise exception 'ask_mu_not_allowed';
  end if;

  return v_row;
end;
$$;

revoke all on function public.ask_mu_lock_content_for_review (text) from public, anon, authenticated;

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
    set last_reviewed_at = now(), owner = (select auth.uid()), needs_review = false, rejected_at = null
    where key = p_key;

  insert into public.audit_log (actor, action, entity, entity_id, old_value, new_value)
    values ((select auth.uid()), 'content.review', 'content', p_key,
      jsonb_build_object('last_reviewed_at', v_row.last_reviewed_at, 'needs_review', v_row.needs_review,
        'rejected_at', v_row.rejected_at),
      jsonb_build_object('last_reviewed_at', now(), 'needs_review', false, 'rejected_at', null));
exception
  when check_violation then
    raise exception 'ask_mu_invalid_input';
end;
$$;

-- Deleting would not last: the next loader run inserts the key again. So the row stays a
-- draft, marked, and leaves the queue. An approved row that is rejected stops being public.
create or replace function public.ask_mu_reject_content (p_key text)
  returns void
  language plpgsql
  security definer
  set search_path = ''
as $$
declare
  v_row public.content := public.ask_mu_lock_content_for_review(p_key);
begin
  update public.content
    set rejected_at = now(), last_reviewed_at = null, owner = null
    where key = p_key;

  insert into public.audit_log (actor, action, entity, entity_id, old_value, new_value)
    values ((select auth.uid()), 'content.reject', 'content', p_key,
      jsonb_build_object('last_reviewed_at', v_row.last_reviewed_at, 'rejected_at', v_row.rejected_at),
      jsonb_build_object('last_reviewed_at', null, 'rejected_at', now()));
end;
$$;

grant execute on function public.ask_mu_reject_content (text) to authenticated;

-- An edit is new text, so the row becomes a draft that needs approving, like any change.
-- Kind, topic, office and source stay with the files: an office cannot move a row into or
-- out of its own section. The trigger clears the vectors with the old text, so the new
-- ones go in after it. With the model service down they stay empty, and the next loader
-- run fills them.
create or replace function public.ask_mu_edit_content (
  p_key text,
  p_title_en text,
  p_title_bn text,
  p_body_en text,
  p_body_bn text,
  p_contact text default null,
  p_vector_en extensions.vector default null,
  p_vector_bn extensions.vector default null
)
  returns void
  language plpgsql
  security definer
  set search_path = ''
as $$
declare
  v_row public.content := public.ask_mu_lock_content_for_review(p_key);
  v_title_en text := nullif(btrim(p_title_en), '');
  v_title_bn text := nullif(btrim(p_title_bn), '');
  v_body_en text := nullif(btrim(p_body_en), '');
  v_body_bn text := nullif(btrim(p_body_bn), '');
  v_contact text := nullif(btrim(p_contact), '');
begin
  if v_title_en is null or v_title_bn is null or v_body_en is null or v_body_bn is null
    or char_length(v_title_en) > 300 or char_length(v_title_bn) > 300
    or char_length(v_body_en) > 5000 or char_length(v_body_bn) > 5000
    or char_length(v_contact) > 300
  then
    raise exception 'ask_mu_invalid_input';
  end if;

  update public.content set
    title_en = v_title_en,
    title_bn = v_title_bn,
    body_en = v_body_en,
    body_bn = v_body_bn,
    contact = v_contact,
    edited_at = now()
  where key = p_key;

  if p_vector_en is not null or p_vector_bn is not null then
    update public.content set
      embedding_en = coalesce(p_vector_en, embedding_en),
      embedding_bn = coalesce(p_vector_bn, embedding_bn)
    where key = p_key;
  end if;
exception
  -- A vector of the wrong length
  when data_exception then
    raise exception 'ask_mu_invalid_input';
end;
$$;

grant execute on function public.ask_mu_edit_content (text, text, text, text, text, text, extensions.vector, extensions.vector) to authenticated;

-- ----------------------------------------------------------------------------
-- Unverified notices (FR-ADM-03). Whoever could post the notice as Official may verify
-- or reject it: admin, office staff, or a teacher of the notice's department.
-- ----------------------------------------------------------------------------
create or replace function public.ask_mu_can_verify_notice (p_department public.ask_mu_department)
  returns boolean
  language sql
  stable
  security definer
  set search_path = ''
as $$
  select coalesce(public.ask_mu_my_role() in ('staff', 'admin'), false)
    or coalesce(
      public.ask_mu_my_role() = 'teacher'
        and p_department = (select department from public.ask_mu_profiles where account_id = (select auth.uid())),
      false
    );
$$;

grant execute on function public.ask_mu_can_verify_notice (public.ask_mu_department) to authenticated;

-- Invoker: notices are public, so this only narrows them to the caller's queue
create or replace function public.ask_mu_unverified_notices ()
  returns setof public.notices
  language sql
  stable
  set search_path = ''
as $$
  select * from public.notices
  where trust = 'unverified' and public.ask_mu_can_verify_notice(department)
  order by published_at desc nulls last, id;
$$;

grant execute on function public.ask_mu_unverified_notices () to authenticated;

create or replace function public.ask_mu_verify_notice (p_id uuid)
  returns void
  language plpgsql
  security definer
  set search_path = ''
as $$
declare
  v_notice public.notices;
begin
  select * into v_notice from public.notices where id = p_id for update;

  if not found or v_notice.trust <> 'unverified'
    or public.ask_mu_can_verify_notice(v_notice.department) is not true
  then
    raise exception 'ask_mu_not_allowed';
  end if;

  update public.notices set trust = 'official' where id = p_id;

  insert into public.audit_log (actor, action, entity, entity_id, old_value, new_value)
    values ((select auth.uid()), 'notice.verify', 'notices', p_id::text,
      jsonb_build_object('trust', 'unverified'), jsonb_build_object('trust', 'official'));
end;
$$;

grant execute on function public.ask_mu_verify_notice (uuid) to authenticated;

-- No collector reads a forwarded notice again, so deleting it lasts, and the audit row
-- keeps the whole notice. Returns the file link when the server should remove the file:
-- only from the poster's own upload folder, because the poster typed the link and could
-- point it at someone else's file, and only when no other notice still links it.
create or replace function public.ask_mu_reject_notice (p_id uuid)
  returns text
  language plpgsql
  security definer
  set search_path = ''
as $$
declare
  v_notice public.notices;
begin
  select * into v_notice from public.notices where id = p_id for update;

  if not found or v_notice.trust <> 'unverified'
    or public.ask_mu_can_verify_notice(v_notice.department) is not true
  then
    raise exception 'ask_mu_not_allowed';
  end if;

  delete from public.notices where id = p_id;

  insert into public.audit_log (actor, action, entity, entity_id, old_value)
    values ((select auth.uid()), 'notice.reject', 'notices', p_id::text,
      to_jsonb(v_notice) - 'search_text');

  if v_notice.attachment_url like '%/storage/v1/object/public/notice_files/' || v_notice.created_by || '/%'
    and not exists (select 1 from public.notices where attachment_url = v_notice.attachment_url)
  then
    return v_notice.attachment_url;
  end if;

  return null;
end;
$$;

grant execute on function public.ask_mu_reject_notice (uuid) to authenticated;

-- ----------------------------------------------------------------------------
-- Unanswered questions and error reports (FR-ADM-04, FR-ADM-06). The audit keeps the
-- topic or status only, never the message, because chat text goes after a year and the
-- audit stays.
-- ----------------------------------------------------------------------------
create or replace function public.ask_mu_assign_unanswered (p_id uuid, p_topic text)
  returns void
  language plpgsql
  security definer
  set search_path = ''
as $$
declare
  v_old text;
begin
  if public.ask_mu_is_admin() is not true then
    raise exception 'ask_mu_not_allowed';
  end if;

  select assigned_topic into v_old from public.chat_unanswered where id = p_id for update;

  if not found then
    raise exception 'ask_mu_invalid_input';
  end if;

  update public.chat_unanswered set assigned_topic = p_topic where id = p_id;

  insert into public.audit_log (actor, action, entity, entity_id, old_value, new_value)
    values ((select auth.uid()), 'unanswered.assign', 'chat_unanswered', p_id::text,
      jsonb_build_object('assigned_topic', v_old), jsonb_build_object('assigned_topic', p_topic));
exception
  when check_violation then
    raise exception 'ask_mu_invalid_input';
end;
$$;

grant execute on function public.ask_mu_assign_unanswered (uuid, text) to authenticated;

create or replace function public.ask_mu_set_report_status (p_id uuid, p_status text)
  returns void
  language plpgsql
  security definer
  set search_path = ''
as $$
declare
  v_old text;
begin
  if public.ask_mu_is_admin() is not true then
    raise exception 'ask_mu_not_allowed';
  end if;

  select status into v_old from public.chat_reports where id = p_id for update;

  if not found then
    raise exception 'ask_mu_invalid_input';
  end if;

  update public.chat_reports set status = p_status where id = p_id;

  insert into public.audit_log (actor, action, entity, entity_id, old_value, new_value)
    values ((select auth.uid()), 'report.status', 'chat_reports', p_id::text,
      jsonb_build_object('status', v_old), jsonb_build_object('status', p_status));
exception
  when check_violation or not_null_violation then
    raise exception 'ask_mu_invalid_input';
end;
$$;

grant execute on function public.ask_mu_set_report_status (uuid, text) to authenticated;

-- ----------------------------------------------------------------------------
-- Source health (FR-ADM-01). One rule for "behind", used by the guest warning and by the
-- admin page, so the two cannot disagree.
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
      or p_source.last_success_at
        < now() - coalesce((p_source.config ->> 'behind_after')::interval, interval '1 hour')
    );
$$;

revoke all on function public.ask_mu_source_is_behind (public.sources) from public, anon, authenticated;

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
  where public.ask_mu_source_is_behind(s)
  order by s.name;
$$;

-- Items: notices seen per source. The page check collects no notices, so it counts the
-- pages it has checked.
create or replace function public.ask_mu_source_health ()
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
    item_count bigint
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
    end
  from public.sources s
  where public.ask_mu_is_admin()
  order by 4, s.name;
$$;

grant execute on function public.ask_mu_source_health () to authenticated;

-- ----------------------------------------------------------------------------
-- User management (FR-ADM-02, FR-ACC-08). Search by name, email or Student ID.
-- strpos, not like, so % and _ in a search are plain letters.
-- ----------------------------------------------------------------------------
create or replace function public.ask_mu_admin_users (
  p_query text default null,
  p_offset integer default 0,
  p_limit integer default 50
)
  returns table (
    account_id uuid,
    name text,
    email text,
    student_id text,
    role public.ask_mu_role,
    status public.ask_mu_profile_status,
    department public.ask_mu_department,
    batch text,
    office text,
    created_at timestamptz
  )
  language sql
  stable
  security definer
  set search_path = ''
as $$
  with q as (select lower(nullif(btrim(p_query), '')) as text)
  select p.account_id, a.name::text, a.email::text, p.student_id, p.role, p.status,
    p.department, p.batch, p.office, p.created_at
  from public.ask_mu_profiles p
  join public.accounts a on a.id = p.account_id
  cross join q
  where public.ask_mu_is_admin()
    and (
      q.text is null
      or strpos(lower(a.name), q.text) > 0
      or strpos(lower(a.email), q.text) > 0
      or strpos(lower(p.student_id), q.text) > 0
    )
  order by a.name, p.account_id
  limit least(greatest(p_limit, 1), 100)
  offset greatest(p_offset, 0);
$$;

grant execute on function public.ask_mu_admin_users (text, integer, integer) to authenticated;

-- The offices content names, for the admin's office picker
create or replace function public.ask_mu_content_offices ()
  returns setof text
  language sql
  stable
  security definer
  set search_path = ''
as $$
  select distinct c.office from public.content c
  where c.office is not null and public.ask_mu_is_admin()
  order by 1;
$$;

grant execute on function public.ask_mu_content_offices () to authenticated;

-- Gains the office. Pass null to keep a value, and an empty office to clear it. Only
-- office staff keep an office, so a role change away from staff clears it.
drop function public.ask_mu_admin_update_profile (uuid, public.ask_mu_role, public.ask_mu_profile_status);

create function public.ask_mu_admin_update_profile (
  p_account_id uuid,
  p_role public.ask_mu_role default null,
  p_status public.ask_mu_profile_status default null,
  p_office text default null
)
  returns void
  language plpgsql
  security definer
  set search_path = ''
as $$
declare
  v_target public.ask_mu_profiles;
  v_role public.ask_mu_role;
  v_office text;
begin
  if public.ask_mu_is_admin() is not true or p_account_id = (select auth.uid()) then
    raise exception 'ask_mu_not_allowed';
  end if;

  if p_status is not null and p_status not in ('approved', 'suspended') then
    raise exception 'ask_mu_invalid_input';
  end if;

  select * into v_target from public.ask_mu_profiles
    where account_id = p_account_id
    for update;

  if not found then
    raise exception 'ask_mu_not_allowed';
  end if;

  v_role := coalesce(p_role, v_target.role);
  v_office := case
    when v_role <> 'staff' then null
    when p_office is null then v_target.office
    else nullif(btrim(p_office), '')
  end;

  update public.ask_mu_profiles set
    role = v_role,
    status = coalesce(p_status, status),
    office = v_office,
    approved_by = case when p_status = 'approved' then (select auth.uid()) else approved_by end
  where account_id = p_account_id;

  insert into public.audit_log (actor, action, entity, entity_id, old_value, new_value)
    values ((select auth.uid()), 'profile.admin_update', 'ask_mu_profiles', p_account_id::text,
      jsonb_build_object('role', v_target.role, 'status', v_target.status, 'office', v_target.office),
      jsonb_build_object('role', v_role, 'status', coalesce(p_status, v_target.status), 'office', v_office));
exception
  when unique_violation then
    raise exception 'ask_mu_student_id_taken';
  when check_violation then
    raise exception 'ask_mu_invalid_input';
end;
$$;

grant execute on function public.ask_mu_admin_update_profile (uuid, public.ask_mu_role, public.ask_mu_profile_status, text) to authenticated;

-- ----------------------------------------------------------------------------
-- Audit log page (FR-ADM-05). Newest first, keyset paging by id.
-- ----------------------------------------------------------------------------
create or replace function public.ask_mu_audit_entries (
  p_before bigint default null,
  p_limit integer default 50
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
    new_value jsonb
  )
  language sql
  stable
  security definer
  set search_path = ''
as $$
  select l.id, l.created_at, l.action, l.entity, l.entity_id, a.name::text, a.email::text,
    l.old_value, l.new_value
  from public.audit_log l
  left join public.accounts a on a.id = l.actor
  where public.ask_mu_is_admin()
    and (p_before is null or l.id < p_before)
  order by l.id desc
  limit least(greatest(p_limit, 1), 100);
$$;

grant execute on function public.ask_mu_audit_entries (bigint, integer) to authenticated;

-- ----------------------------------------------------------------------------
-- Ownership handover. When a reviewer deletes their account, the rows they approved move
-- to the longest-standing other admin, so approved answers stay public. With no other
-- admin, the foreign key empties the owner and the rows fall back to draft, as before.
-- Either way each row gets an audit entry.
-- ----------------------------------------------------------------------------
create or replace function public.ask_mu_hand_over_content ()
  returns trigger
  language plpgsql
  security definer
  set search_path = ''
as $$
declare
  v_heir uuid;
begin
  select p.account_id into v_heir
    from public.ask_mu_profiles p
    where p.role = 'admin' and p.status = 'approved' and p.account_id <> old.id
    order by p.created_at, p.account_id
    limit 1;

  insert into public.audit_log (action, entity, entity_id, new_value)
    select 'content.handover', 'content', c.key,
      case when v_heir is null
        then jsonb_build_object('owner', null, 'last_reviewed_at', null)
        else jsonb_build_object('owner', v_heir)
      end
    from public.content c
    where c.owner = old.id;

  if v_heir is not null then
    update public.content set owner = v_heir where owner = old.id;
  end if;

  return old;
end;
$$;

revoke all on function public.ask_mu_hand_over_content () from public, anon, authenticated;

create trigger ask_mu_hand_over_content
  before delete on auth.users
  for each row execute function public.ask_mu_hand_over_content ();

-- ----------------------------------------------------------------------------
-- Consent (NFR-PRV-01). The checkbox sits on the onboarding form, before the Student ID
-- is typed, and the server refuses the form without it.
-- ----------------------------------------------------------------------------
drop function public.ask_mu_submit_onboarding (public.ask_mu_role, public.ask_mu_department, text, text);

create function public.ask_mu_submit_onboarding (
  p_role public.ask_mu_role,
  p_department public.ask_mu_department default null,
  p_student_id text default null,
  p_batch text default null,
  p_consent boolean default false
)
  returns void
  language plpgsql
  security definer
  set search_path = ''
as $$
declare
  v_me public.ask_mu_profiles;
  v_student_id text := upper(btrim(p_student_id));
  v_batch text := btrim(p_batch);
begin
  select * into v_me from public.ask_mu_profiles
    where account_id = (select auth.uid())
    for update;

  if not found then
    raise exception 'ask_mu_not_allowed';
  end if;

  if v_me.onboarded_at is not null and v_me.status <> 'rejected' then
    raise exception 'ask_mu_already_submitted';
  end if;

  if p_consent is not true then
    raise exception 'ask_mu_consent_required';
  end if;

  if p_role is null or p_role not in ('student', 'teacher', 'staff', 'driver') then
    raise exception 'ask_mu_invalid_input';
  end if;

  if p_role = 'student' and (
    p_department is null
    or v_student_id is null or v_student_id !~ '^[A-Z0-9][A-Z0-9-]{3,19}$'
    or v_batch is null or v_batch !~ '^[0-9]{1,3}$'
  ) then
    raise exception 'ask_mu_invalid_input';
  end if;

  if p_role = 'teacher' and p_department is null then
    raise exception 'ask_mu_invalid_input';
  end if;

  if p_role = 'student' and exists (
    select 1 from public.ask_mu_profiles
    where student_id = v_student_id and status in ('approved', 'suspended')
  ) then
    raise exception 'ask_mu_student_id_taken';
  end if;

  update public.ask_mu_profiles set
    role = p_role,
    status = 'pending',
    department = case when p_role in ('student', 'teacher') then p_department end,
    student_id = case when p_role = 'student' then v_student_id end,
    batch = case when p_role = 'student' then v_batch end,
    approved_by = null,
    onboarded_at = now(),
    consented_at = now()
  where account_id = v_me.account_id;
end;
$$;

grant execute on function public.ask_mu_submit_onboarding (public.ask_mu_role, public.ask_mu_department, text, text, boolean) to authenticated;

-- ----------------------------------------------------------------------------
-- Stored data (NFR-PRV-02): name, email, Student ID, department, batch and role only.
-- The Google picture link is none of these, so it is no longer copied, and the menu
-- shows initials. Google's own sign-in data stays in auth.users, outside the app tables.
-- ----------------------------------------------------------------------------
create or replace function public.ask_mu_create_account ()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.accounts (id, primary_owner_user_id, name, email)
  values (
    new.id,
    new.id,
    coalesce(new.raw_user_meta_data ->> 'name', split_part(new.email, '@', 1), ''),
    new.email
  );
  return new;
end;
$$;

revoke all on function public.ask_mu_create_account () from public, anon, authenticated;

update public.accounts set picture_url = null where picture_url is not null;
