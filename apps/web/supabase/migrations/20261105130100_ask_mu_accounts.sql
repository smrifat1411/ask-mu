/*
 * Ask MU: accounts (Batch 2)
 * Onboarding, approval, server-side roles and suspension.
 *
 * ask_mu_profiles has no direct write access. Every change goes through a function
 * below, so a user can never set their own role or status, and each decision
 * lands in audit_log.
 */

-- ----------------------------------------------------------------------------
-- Access: close direct writes, and fix the grants the foundation missed
-- ----------------------------------------------------------------------------
drop policy ask_mu_profiles_update_self on public.ask_mu_profiles;
drop policy ask_mu_profiles_read_self on public.ask_mu_profiles;

revoke all on public.ask_mu_profiles from anon, authenticated;
revoke all on public.sources from anon;
grant select on public.ask_mu_profiles to authenticated;

-- Guests read notices and content directly. anon holds table grants on those three
-- public tables only, and execute on no function, so schema usage exposes nothing else.
grant usage on schema public to anon;

-- These returned NULL, not false, for anyone without an approved role. In plpgsql
-- "if not null" does not fire, so a guard built on them let pending users through.
create or replace function public.ask_mu_is_staff ()
  returns boolean
  language sql
  stable
  security definer
  set search_path = ''
as $$
  select public.is_super_admin()
    or coalesce(public.ask_mu_my_role() in ('teacher', 'staff', 'admin'), false);
$$;

create or replace function public.ask_mu_is_admin ()
  returns boolean
  language sql
  stable
  security definer
  set search_path = ''
as $$
  select public.is_super_admin() or coalesce(public.ask_mu_my_role() = 'admin', false);
$$;

-- RLS policies run these as the caller, so the caller needs execute on them
grant execute on function public.ask_mu_my_role () to authenticated, service_role;
grant execute on function public.ask_mu_is_staff () to authenticated, service_role;
grant execute on function public.ask_mu_is_admin () to authenticated, service_role;

-- Reviewers read the queue through ask_mu_pending_reviews, not through this policy
create policy ask_mu_profiles_read on public.ask_mu_profiles
  for select to authenticated
  using (account_id = (select auth.uid()) or public.ask_mu_is_admin());

-- ----------------------------------------------------------------------------
-- Profile columns
-- ----------------------------------------------------------------------------
alter table public.ask_mu_profiles
  add column onboarded_at timestamptz,
  alter column department type public.ask_mu_department
    using department::public.ask_mu_department;

comment on column public.ask_mu_profiles.onboarded_at is 'When the user last submitted the onboarding form. Null means not onboarded yet.';

-- A Student ID belongs to one account once approved. Pending claims do not hold it,
-- so nobody can lock a real student out by typing their ID first. Suspended accounts
-- keep theirs, so a suspended user cannot rejoin with the same ID on another Gmail.
alter table public.ask_mu_profiles drop constraint ask_mu_profiles_student_id_key;
create unique index ix_ask_mu_profiles_student_id_held on public.ask_mu_profiles (student_id)
  where status in ('approved', 'suspended');

create index ix_ask_mu_profiles_pending on public.ask_mu_profiles (department, batch)
  where status = 'pending';

-- ----------------------------------------------------------------------------
-- Account deletion: these references blocked deleting a user who had approved
-- someone or written anything. The record stays, the link to the person goes.
-- ----------------------------------------------------------------------------
alter table public.ask_mu_profiles drop constraint ask_mu_profiles_approved_by_fkey,
  add constraint ask_mu_profiles_approved_by_fkey foreign key (approved_by) references auth.users on delete set null;
alter table public.notices drop constraint notices_created_by_fkey,
  add constraint notices_created_by_fkey foreign key (created_by) references auth.users on delete set null;
alter table public.content drop constraint content_owner_fkey,
  add constraint content_owner_fkey foreign key (owner) references auth.users on delete set null;
alter table public.audit_log drop constraint audit_log_actor_fkey,
  add constraint audit_log_actor_fkey foreign key (actor) references auth.users on delete set null;

create index ix_ask_mu_profiles_approved_by on public.ask_mu_profiles (approved_by);
create index ix_notices_created_by on public.notices (created_by);
create index ix_content_owner on public.content (owner);
create index ix_audit_log_actor on public.audit_log (actor);

-- ----------------------------------------------------------------------------
-- Onboarding (FR-ACC-03): the user states who they are, and stays pending.
-- Role is only a claim until approved: ask_mu_my_role ignores unapproved profiles.
-- Class Rep and admin can never be claimed here. Details cannot change while a
-- review is open, so a reviewer always approves what they saw. A rejected user
-- can submit again.
-- ----------------------------------------------------------------------------
create or replace function public.ask_mu_submit_onboarding (
  p_role public.ask_mu_role,
  p_department public.ask_mu_department default null,
  p_student_id text default null,
  p_batch text default null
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
    onboarded_at = now()
  where account_id = v_me.account_id;
end;
$$;

grant execute on function public.ask_mu_submit_onboarding (public.ask_mu_role, public.ask_mu_department, text, text) to authenticated;

-- ----------------------------------------------------------------------------
-- Who may review whom (FR-ACC-04). The one place this rule lives.
-- Admin: anyone. Class Rep: students of their own department and batch.
-- Teacher: students of their own department, since no teaching list exists yet.
-- Teachers, office staff and drivers are approved by admin only.
-- ----------------------------------------------------------------------------
create or replace function public.ask_mu_can_review (p_target public.ask_mu_profiles)
  returns boolean
  language sql
  stable
  security definer
  set search_path = ''
as $$
  select p_target.status = 'pending'
    and p_target.onboarded_at is not null
    and p_target.account_id <> (select auth.uid())
    and (
      public.ask_mu_is_admin()
      or (
        p_target.role = 'student'
        and exists (
          select 1 from public.ask_mu_profiles me
          where me.account_id = (select auth.uid())
            and me.status = 'approved'
            and me.department = p_target.department
            and (me.role = 'teacher' or (me.role = 'class_rep' and me.batch = p_target.batch))
        )
      )
    );
$$;

-- Pending people this caller may review. Runs as definer because accounts RLS
-- hides other users' names and emails; ask_mu_can_review keeps it to the caller's scope.
create or replace function public.ask_mu_pending_reviews ()
  returns table (
    account_id uuid,
    name text,
    email text,
    student_id text,
    department public.ask_mu_department,
    batch text,
    role public.ask_mu_role,
    onboarded_at timestamptz,
    duplicate_student_id boolean
  )
  language sql
  stable
  security definer
  set search_path = ''
as $$
  select p.account_id, a.name::text, a.email::text, p.student_id, p.department, p.batch, p.role, p.onboarded_at,
    p.student_id is not null and count(*) over (partition by p.student_id) > 1
  from public.ask_mu_profiles p
  join public.accounts a on a.id = p.account_id
  where public.ask_mu_can_review(p)
  order by p.onboarded_at;
$$;

grant execute on function public.ask_mu_pending_reviews () to authenticated;

create or replace function public.ask_mu_review_profile (p_account_id uuid, p_approve boolean)
  returns void
  language plpgsql
  security definer
  set search_path = ''
as $$
declare
  v_target public.ask_mu_profiles;
  v_status public.ask_mu_profile_status := case when p_approve then 'approved' else 'rejected' end;
begin
  select * into v_target from public.ask_mu_profiles
    where account_id = p_account_id
    for update;

  if not found or public.ask_mu_can_review(v_target) is not true then
    raise exception 'ask_mu_not_allowed';
  end if;

  update public.ask_mu_profiles set status = v_status, approved_by = (select auth.uid())
    where account_id = p_account_id;

  insert into public.audit_log (actor, action, entity, entity_id, old_value, new_value)
    values ((select auth.uid()), 'profile.review', 'ask_mu_profiles', p_account_id::text,
      jsonb_build_object('status', v_target.status), jsonb_build_object('status', v_status));
exception
  when unique_violation then
    raise exception 'ask_mu_student_id_taken';
end;
$$;

grant execute on function public.ask_mu_review_profile (uuid, boolean) to authenticated;

-- ----------------------------------------------------------------------------
-- Admin role assignment and suspension (FR-ACC-08). Pass null to keep a value.
-- Suspension bites on the next request: ask_mu_my_role returns null unless
-- status is approved, so every RLS check fails straight away.
-- ----------------------------------------------------------------------------
create or replace function public.ask_mu_admin_update_profile (
  p_account_id uuid,
  p_role public.ask_mu_role default null,
  p_status public.ask_mu_profile_status default null
)
  returns void
  language plpgsql
  security definer
  set search_path = ''
as $$
declare
  v_target public.ask_mu_profiles;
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

  update public.ask_mu_profiles set
    role = coalesce(p_role, role),
    status = coalesce(p_status, status),
    approved_by = case when p_status = 'approved' then (select auth.uid()) else approved_by end
  where account_id = p_account_id;

  insert into public.audit_log (actor, action, entity, entity_id, old_value, new_value)
    values ((select auth.uid()), 'profile.admin_update', 'ask_mu_profiles', p_account_id::text,
      jsonb_build_object('role', v_target.role, 'status', v_target.status),
      jsonb_build_object('role', coalesce(p_role, v_target.role), 'status', coalesce(p_status, v_target.status)));
exception
  when unique_violation then
    raise exception 'ask_mu_student_id_taken';
end;
$$;

grant execute on function public.ask_mu_admin_update_profile (uuid, public.ask_mu_role, public.ask_mu_profile_status) to authenticated;
