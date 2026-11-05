/*
 * Ask MU: data foundation (Batch 1a)
 * Tables: ask_mu_profiles, sources, notices, notice_sources, content, audit_log.
 * Personal-accounts model (teams disabled). App roles live on ask_mu_profiles.
 * Public read for notices and content (guests allowed). Writes for staff/admin or service_role.
 */

-- ----------------------------------------------------------------------------
-- Enums
-- ----------------------------------------------------------------------------
create type public.ask_mu_role as enum ('student', 'class_rep', 'teacher', 'staff', 'admin');
create type public.ask_mu_profile_status as enum ('pending', 'approved', 'rejected');
create type public.ask_mu_trust as enum ('official', 'unverified');
create type public.ask_mu_source_kind as enum ('website', 'telegram', 'whatsapp', 'facebook', 'classroom', 'manual', 'other');
create type public.ask_mu_notice_category as enum ('class_change', 'exam', 'result', 'holiday', 'admission', 'payment', 'event', 'general');
create type public.ask_mu_content_kind as enum ('admission', 'service', 'directory', 'faq', 'general');

-- ----------------------------------------------------------------------------
-- Profiles: one row per personal account, holding the app role and student info
-- ----------------------------------------------------------------------------
create table if not exists public.ask_mu_profiles (
  account_id uuid primary key references public.accounts (id) on delete cascade,
  student_id text unique,
  department text,
  batch text,
  role public.ask_mu_role not null default 'student',
  status public.ask_mu_profile_status not null default 'pending',
  approved_by uuid references auth.users,
  created_at timestamptz,
  updated_at timestamptz
);

comment on table public.ask_mu_profiles is 'Ask MU per-user profile: app role, status and student identity.';

alter table public.ask_mu_profiles enable row level security;
revoke all on public.ask_mu_profiles from authenticated, service_role;
grant select, insert, update, delete on public.ask_mu_profiles to service_role;
grant select, update on public.ask_mu_profiles to authenticated;

create trigger ask_mu_profiles_set_timestamps
  before insert or update on public.ask_mu_profiles
  for each row execute function public.trigger_set_timestamps();

-- Auto-create a profile when a personal account is created
create or replace function public.ask_mu_create_profile ()
  returns trigger
  language plpgsql
  security definer
  set search_path = ''
as $$
begin
  if new.is_personal_account then
    insert into public.ask_mu_profiles (account_id)
      values (new.id)
      on conflict (account_id) do nothing;
  end if;
  return new;
end;
$$;

create trigger ask_mu_accounts_create_profile
  after insert on public.accounts
  for each row execute function public.ask_mu_create_profile ();

-- ----------------------------------------------------------------------------
-- Role helper functions (read only the caller's own role; safe as definer)
-- ----------------------------------------------------------------------------
create or replace function public.ask_mu_my_role ()
  returns public.ask_mu_role
  language sql
  stable
  security definer
  set search_path = ''
as $$
  select p.role
  from public.ask_mu_profiles p
  join public.accounts a on a.id = p.account_id
  where a.primary_owner_user_id = (select auth.uid())
    and a.is_personal_account = true
    and p.status = 'approved'
  limit 1;
$$;

create or replace function public.ask_mu_is_staff ()
  returns boolean
  language sql
  stable
  security definer
  set search_path = ''
as $$
  select public.is_super_admin()
    or public.ask_mu_my_role() in ('teacher', 'staff', 'admin');
$$;

create or replace function public.ask_mu_is_admin ()
  returns boolean
  language sql
  stable
  security definer
  set search_path = ''
as $$
  select public.is_super_admin() or public.ask_mu_my_role() = 'admin';
$$;

-- Profiles RLS: a user sees and edits their own; staff see all; admin edits all
create policy ask_mu_profiles_read_self on public.ask_mu_profiles
  for select to authenticated
  using (
    account_id in (
      select id from public.accounts
      where primary_owner_user_id = (select auth.uid()) and is_personal_account = true
    )
    or public.ask_mu_is_staff()
  );

create policy ask_mu_profiles_update_self on public.ask_mu_profiles
  for update to authenticated
  using (
    account_id in (
      select id from public.accounts
      where primary_owner_user_id = (select auth.uid()) and is_personal_account = true
    )
    or public.ask_mu_is_admin()
  )
  with check (
    account_id in (
      select id from public.accounts
      where primary_owner_user_id = (select auth.uid()) and is_personal_account = true
    )
    or public.ask_mu_is_admin()
  );

-- ----------------------------------------------------------------------------
-- Sources: the channels notices are collected from
-- ----------------------------------------------------------------------------
create table if not exists public.sources (
  id uuid primary key default extensions.uuid_generate_v4 (),
  kind public.ask_mu_source_kind not null,
  name text not null,
  url text,
  config jsonb not null default '{}'::jsonb,
  is_active boolean not null default true,
  last_success_at timestamptz,
  last_failure_at timestamptz,
  last_error text,
  created_at timestamptz,
  updated_at timestamptz
);

comment on table public.sources is 'Channels that notices are collected from (website, Telegram, etc.).';

alter table public.sources enable row level security;
revoke all on public.sources from authenticated, service_role;
grant select, insert, update, delete on public.sources to service_role;
grant select on public.sources to authenticated;

create trigger sources_set_timestamps
  before insert or update on public.sources
  for each row execute function public.trigger_set_timestamps();

create policy sources_staff_read on public.sources
  for select to authenticated using (public.ask_mu_is_staff());
create policy sources_admin_write on public.sources
  for all to authenticated using (public.ask_mu_is_admin()) with check (public.ask_mu_is_admin());

-- ----------------------------------------------------------------------------
-- Notices: the standard notice shape (public read)
-- ----------------------------------------------------------------------------
create table if not exists public.notices (
  id uuid primary key default extensions.uuid_generate_v4 (),
  title text not null,
  body text,
  published_at timestamptz,
  category public.ask_mu_notice_category not null default 'general',
  department text,
  batch text,
  trust public.ask_mu_trust not null default 'unverified',
  original_url text,
  attachment_url text,
  content_hash text unique,
  created_by uuid references auth.users,
  created_at timestamptz,
  updated_at timestamptz
);

comment on table public.notices is 'Notices in one standard shape, merged across sources. Public read.';
comment on column public.notices.content_hash is 'Hash of the notice content for duplicate detection and idempotent import.';

alter table public.notices enable row level security;
revoke all on public.notices from anon, authenticated, service_role;
grant select, insert, update, delete on public.notices to service_role;
grant select on public.notices to anon, authenticated;
grant insert, update, delete on public.notices to authenticated;

create index ix_notices_published_at on public.notices (published_at desc);
create index ix_notices_category on public.notices (category);
create index ix_notices_department_batch on public.notices (department, batch);

create trigger notices_set_timestamps
  before insert or update on public.notices
  for each row execute function public.trigger_set_timestamps();

create policy notices_public_read on public.notices
  for select to anon, authenticated using (true);
create policy notices_staff_write on public.notices
  for all to authenticated using (public.ask_mu_is_staff()) with check (public.ask_mu_is_staff());

-- ----------------------------------------------------------------------------
-- Notice sources: which sources a notice was seen in (dedup, idempotency)
-- ----------------------------------------------------------------------------
create table if not exists public.notice_sources (
  id uuid primary key default extensions.uuid_generate_v4 (),
  notice_id uuid not null references public.notices (id) on delete cascade,
  source_id uuid not null references public.sources (id) on delete cascade,
  external_id text,
  url text,
  collected_at timestamptz not null default now(),
  unique (source_id, external_id)
);

comment on table public.notice_sources is 'Each source a notice appeared in. Unique (source, external_id) makes import idempotent.';

alter table public.notice_sources enable row level security;
revoke all on public.notice_sources from anon, authenticated, service_role;
grant select, insert, update, delete on public.notice_sources to service_role;
grant select on public.notice_sources to anon, authenticated;

create index ix_notice_sources_notice_id on public.notice_sources (notice_id);

create policy notice_sources_public_read on public.notice_sources
  for select to anon, authenticated using (true);
create policy notice_sources_staff_write on public.notice_sources
  for all to authenticated using (public.ask_mu_is_staff()) with check (public.ask_mu_is_staff());

-- ----------------------------------------------------------------------------
-- Content: approved knowledge base (admission, services, directory, faq)
-- ----------------------------------------------------------------------------
create table if not exists public.content (
  id uuid primary key default extensions.uuid_generate_v4 (),
  kind public.ask_mu_content_kind not null,
  key text unique,
  title_en text,
  title_bn text,
  body_en text,
  body_bn text,
  tags text[] not null default '{}',
  office text,
  contact text,
  source_url text,
  owner uuid references auth.users,
  trust public.ask_mu_trust not null default 'official',
  needs_review boolean not null default false,
  last_reviewed_at timestamptz,
  created_at timestamptz,
  updated_at timestamptz
);

comment on table public.content is 'Approved knowledge-base content in Bangla and English. Public read.';

alter table public.content enable row level security;
revoke all on public.content from anon, authenticated, service_role;
grant select, insert, update, delete on public.content to service_role;
grant select on public.content to anon, authenticated;
grant insert, update, delete on public.content to authenticated;

create index ix_content_kind on public.content (kind);

create trigger content_set_timestamps
  before insert or update on public.content
  for each row execute function public.trigger_set_timestamps();

create policy content_public_read on public.content
  for select to anon, authenticated using (true);
create policy content_staff_write on public.content
  for all to authenticated using (public.ask_mu_is_staff()) with check (public.ask_mu_is_staff());

-- ----------------------------------------------------------------------------
-- Audit log: who changed what (admin read only)
-- ----------------------------------------------------------------------------
create table if not exists public.audit_log (
  id bigint generated always as identity primary key,
  actor uuid references auth.users,
  action text not null,
  entity text not null,
  entity_id text,
  old_value jsonb,
  new_value jsonb,
  created_at timestamptz not null default now()
);

comment on table public.audit_log is 'Record of changes: who, what, when, old and new values.';

alter table public.audit_log enable row level security;
revoke all on public.audit_log from anon, authenticated, service_role;
grant select, insert on public.audit_log to service_role;
grant select on public.audit_log to authenticated;

create index ix_audit_log_entity on public.audit_log (entity, entity_id);
create index ix_audit_log_created_at on public.audit_log (created_at desc);

create policy audit_log_admin_read on public.audit_log
  for select to authenticated using (public.ask_mu_is_admin());
