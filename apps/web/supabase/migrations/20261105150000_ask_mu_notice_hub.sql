/*
 * Ask MU: Notice Hub (Batch 3)
 * Text search, notices added by hand, the file bucket, and public source names.
 *
 * notices and notice_sources lose direct writes for signed-in users. A notice now
 * arrives through a collector (service role) or ask_mu_add_notice, so the server
 * always decides trust, and every notice added by hand lands in audit_log.
 */

-- ----------------------------------------------------------------------------
-- Access
-- ----------------------------------------------------------------------------
drop policy notices_staff_write on public.notices;
drop policy notice_sources_staff_write on public.notice_sources;
revoke insert, update, delete on public.notices from authenticated;

-- ----------------------------------------------------------------------------
-- Columns
-- search_text is normalized because Bangla letters such as U+09DF have two valid
-- encodings. The stored notices use both, and a phone keyboard can type either,
-- so without this a search silently misses real notices.
-- Links must be http(s): they are rendered as href, so a javascript: URL would run.
-- ----------------------------------------------------------------------------
alter table public.notices
  alter column department type public.ask_mu_department
    using department::public.ask_mu_department,
  add column created_by_role public.ask_mu_role,
  add column search_text text generated always as (
    normalize(title || ' ' || coalesce(body, ''), nfc)
  ) stored,
  add constraint notices_original_url_http check (original_url ~* '^https?://'),
  add constraint notices_attachment_url_http check (attachment_url ~* '^https?://');

comment on column public.notices.created_by_role is 'Role of the person who added the notice, kept after their account is deleted. Null for collected notices.';
comment on column public.notices.search_text is 'Title and body in NFC, for text search. Add a pg_trgm index here if notices grow past tens of thousands.';

-- ----------------------------------------------------------------------------
-- Channels people forward from (US-33). One row per channel, so a forwarded notice
-- lists its real source like any collected one. A later collector for the same
-- channel gets its own row, without this flag.
-- ----------------------------------------------------------------------------
create unique index ix_sources_forwarded on public.sources (kind)
  where (config ->> 'forwarded') = 'true';

insert into public.sources (kind, name, config) values
  ('manual', 'Posted on Ask MU', '{"forwarded": true}'),
  ('whatsapp', 'WhatsApp', '{"forwarded": true}'),
  ('telegram', 'Telegram', '{"forwarded": true}'),
  ('facebook', 'Facebook', '{"forwarded": true}'),
  ('classroom', 'Google Classroom', '{"forwarded": true}'),
  ('other', 'Another channel', '{"forwarded": true}');

-- ----------------------------------------------------------------------------
-- Who may add a notice, and the one place that decides its trust (PRD section 6).
-- Teacher, office staff and admin: Official. Class Rep: Unverified until reviewed.
-- A teacher posts for their own department only, since no teaching list exists yet.
-- ----------------------------------------------------------------------------
create or replace function public.ask_mu_can_post_notice ()
  returns boolean
  language sql
  stable
  security definer
  set search_path = ''
as $$
  select coalesce(public.ask_mu_my_role() in ('class_rep', 'teacher', 'staff', 'admin'), false);
$$;

grant execute on function public.ask_mu_can_post_notice () to authenticated, service_role;

create or replace function public.ask_mu_add_notice (
  p_title text,
  p_category public.ask_mu_notice_category,
  p_channel public.ask_mu_source_kind,
  p_published_on date,
  p_body text default null,
  p_department public.ask_mu_department default null,
  p_batch text default null,
  p_original_url text default null,
  p_attachment_url text default null
)
  returns uuid
  language plpgsql
  security definer
  set search_path = ''
as $$
declare
  v_role public.ask_mu_role := public.ask_mu_my_role();
  v_title text := btrim(p_title);
  v_body text := nullif(btrim(p_body), '');
  v_batch text := nullif(btrim(p_batch), '');
  v_original text := nullif(btrim(p_original_url), '');
  v_attachment text := nullif(btrim(p_attachment_url), '');
  v_today date := (now() at time zone 'Asia/Dhaka')::date;
  v_trust public.ask_mu_trust := case when v_role = 'class_rep' then 'unverified' else 'official' end;
  v_source uuid;
  v_id uuid;
begin
  if public.ask_mu_can_post_notice() is not true then
    raise exception 'ask_mu_not_allowed';
  end if;

  if v_role = 'teacher' and (
    p_department is null
    or p_department is distinct from (
      select department from public.ask_mu_profiles where account_id = (select auth.uid())
    )
  ) then
    raise exception 'ask_mu_not_allowed';
  end if;

  select id into v_source from public.sources
    where kind = p_channel and (config ->> 'forwarded') = 'true';

  -- Optional values are null here, and a null comparison does not fire: that is intended
  if v_source is null
    or (v_role = 'class_rep' and p_channel = 'manual')
    or p_category is null
    or p_published_on is null or p_published_on > v_today
    or v_title is null or char_length(v_title) not between 3 and 300
    or char_length(v_body) > 10000
    or v_batch !~ '^[0-9]{1,3}$'
    or v_original !~* '^https?://' or char_length(v_original) > 2048
    or v_attachment !~* '^https?://' or char_length(v_attachment) > 2048
  then
    raise exception 'ask_mu_invalid_input';
  end if;

  insert into public.notices (
    title, body, published_at, category, department, batch, trust,
    original_url, attachment_url, created_by, created_by_role
  ) values (
    v_title, v_body,
    -- A notice dated today keeps its real time, so it lands at the top of the feed
    case when p_published_on = v_today then now()
      else p_published_on::timestamp at time zone 'Asia/Dhaka' end,
    p_category, p_department, v_batch, v_trust,
    v_original, v_attachment, (select auth.uid()), v_role
  ) returning id into v_id;

  insert into public.notice_sources (notice_id, source_id, external_id, url)
    values (v_id, v_source, v_id::text, v_original);

  insert into public.audit_log (actor, action, entity, entity_id, new_value)
    values ((select auth.uid()), 'notice.add', 'notices', v_id::text,
      jsonb_build_object('title', v_title, 'trust', v_trust, 'category', p_category, 'channel', p_channel));

  return v_id;
end;
$$;

grant execute on function public.ask_mu_add_notice (text, public.ask_mu_notice_category, public.ask_mu_source_kind, date, text, public.ask_mu_department, text, text, text) to authenticated;

-- ----------------------------------------------------------------------------
-- Source names for guests (FR-NTC-06). sources stays closed, because config and
-- last_error are internal. This exposes the name and nothing else.
-- ----------------------------------------------------------------------------
create or replace function public.ask_mu_notice_sources (p_notice_id uuid)
  returns table (
    kind public.ask_mu_source_kind,
    name text,
    url text,
    collected_at timestamptz
  )
  language sql
  stable
  security definer
  set search_path = ''
as $$
  select s.kind, s.name, ns.url, ns.collected_at
  from public.notice_sources ns
  join public.sources s on s.id = ns.source_id
  where ns.notice_id = p_notice_id
  order by ns.collected_at;
$$;

grant execute on function public.ask_mu_notice_sources (uuid) to anon, authenticated;

-- ----------------------------------------------------------------------------
-- Original files (FR-NTC-10, NFR-SEC-06): PDF or image, up to 10 MB, enforced by
-- the bucket. SVG and HTML are left out because they can carry scripts. Files are
-- public like the notices, and each user can only write in their own folder.
-- ----------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('notice_files', 'notice_files', true, 10485760,
    array['application/pdf', 'image/jpeg', 'image/png', 'image/webp']);

create policy notice_files_upload on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'notice_files'
    and public.ask_mu_can_post_notice()
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );
