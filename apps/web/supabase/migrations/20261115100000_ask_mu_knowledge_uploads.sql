/*
 * Ask MU: the admin adds knowledge (Batch 19b)
 *
 * An admin gives a PDF, a public link or pasted text. The app reads it into parts, and
 * each part becomes a content row in the language it is written in: no translation is
 * made, so a row may now hold one language (a person can add the other on Review).
 * A new version of a source is matched part by part: the same text keeps its review,
 * changed text goes back to draft, and a part that is gone is deleted, audited.
 * A signed-in admin writes these rows, so the upload function asks the automatic
 * approval rule itself; the triggers of Batch 19 approve only the loader's rows.
 */

-- ----------------------------------------------------------------------------
-- Sources: one row per PDF, link or pasted text. Read and written through the functions
-- below; the admin may read them directly too.
-- ----------------------------------------------------------------------------
create table public.knowledge_sources (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('pdf', 'page', 'telegram', 'text')),
  name text not null check (char_length(name) between 1 and 300),
  url text check (url ~ '^https://' and char_length(url) <= 2000),
  file_path text check (char_length(file_path) between 1 and 300),
  added_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint knowledge_sources_pdf_has_file check ((kind = 'pdf') = (file_path is not null))
);

comment on table public.knowledge_sources is 'PDFs, links and texts an admin turned into content rows.';
comment on column public.knowledge_sources.file_path is 'The PDF in the knowledge_files bucket. A new version replaces it.';

alter table public.knowledge_sources enable row level security;
revoke all on public.knowledge_sources from anon, authenticated, service_role;
grant select on public.knowledge_sources to authenticated;
grant select, insert, update, delete on public.knowledge_sources to service_role;

create policy knowledge_sources_admin_read on public.knowledge_sources
  for select to authenticated using (public.ask_mu_is_admin());

-- ----------------------------------------------------------------------------
-- Content rows remember their source and page. Deleting a source deletes its rows.
-- ----------------------------------------------------------------------------
alter table public.content
  add column knowledge_source uuid references public.knowledge_sources (id) on delete cascade,
  add column source_page smallint check (source_page between 1 and 10000);

comment on column public.content.knowledge_source is 'The upload this row came from; null for the loader''s rows.';
comment on column public.content.source_page is 'The PDF page the part starts on.';

create index ix_content_knowledge_source on public.content (knowledge_source);

grant select (knowledge_source, source_page) on public.content to anon, authenticated;

-- ----------------------------------------------------------------------------
-- A row is whole when each language has both its title and its body, or neither, and at
-- least one language is there.
-- ----------------------------------------------------------------------------
create function public.ask_mu_content_complete (
  p_title_en text, p_body_en text, p_title_bn text, p_body_bn text
)
  returns boolean
  language sql
  immutable
  set search_path = ''
as $$
  select (p_title_en is null) = (p_body_en is null)
    and (p_title_bn is null) = (p_body_bn is null)
    and (p_title_en is not null or p_title_bn is not null);
$$;

-- A pure check that the table constraint below calls as whoever writes the row. Guests
-- write no content, so they get no execute, as with every function they need not call.
revoke all on function public.ask_mu_content_complete (text, text, text, text) from public;
grant execute on function public.ask_mu_content_complete (text, text, text, text)
  to authenticated, service_role, ask_mu_collector;

-- As in Batch 6, with one whole language now enough for an approved row
alter table public.content
  drop constraint content_approved_complete,
  add constraint content_approved_complete check (
    last_reviewed_at is null or (
      public.ask_mu_content_complete(title_en, body_en, title_bn, body_bn) and owner is not null
    )
  );

-- As in Batch 19, plus: a row in one language is whole, and an upload asks for itself
-- (p_upload), because a signed-in admin wrote it. The triggers still pass false, so a
-- person's edit in the app is never approved by the rule.
drop function public.ask_mu_content_auto_approve (public.content);

create function public.ask_mu_content_auto_approve (
  p_row public.content,
  p_upload boolean default false
)
  returns public.content
  language plpgsql
  security definer
  set search_path = ''
as $$
declare
  v_by uuid := (select auto_approve_by from public.app_settings);
begin
  if v_by is null
    or ((select auth.uid()) is not null and not p_upload)
    or p_row.last_reviewed_at is not null
    or p_row.rejected_at is not null
    or not public.ask_mu_content_complete(p_row.title_en, p_row.body_en, p_row.title_bn, p_row.body_bn)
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

revoke all on function public.ask_mu_content_auto_approve (public.content, boolean) from public, anon, authenticated;

-- As in Batch 8, except that one language may be left empty (both its fields)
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
  if not public.ask_mu_content_complete(v_title_en, v_body_en, v_title_bn, v_body_bn)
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
      embedding_en = case when v_title_en is not null then coalesce(p_vector_en, embedding_en) end,
      embedding_bn = case when v_title_bn is not null then coalesce(p_vector_bn, embedding_bn) end
    where key = p_key;
  end if;
exception
  -- A vector of the wrong length
  when data_exception then
    raise exception 'ask_mu_invalid_input';
end;
$$;

-- ----------------------------------------------------------------------------
-- Matching a source's parts with its rows. A part matches the row with the same title,
-- the first with the first when a title repeats. A row a person retitled no longer
-- matches: it is gone and its part comes back as new.
-- ----------------------------------------------------------------------------
create function public.ask_mu_knowledge_match (p_source uuid, p_parts jsonb)
  returns table (
    ord integer,
    title text,
    body text,
    lang text,
    page integer,
    vector jsonb,
    key text,
    state text
  )
  language sql
  stable
  set search_path = ''
as $$
  with parts as (
    select p.ord::integer as ord, btrim(p.value ->> 'title') as title,
      btrim(p.value ->> 'body') as body, p.value ->> 'lang' as lang,
      (p.value ->> 'page')::integer as page, p.value -> 'vector' as vector
    from jsonb_array_elements(p_parts) with ordinality as p (value, ord)
  ),
  numbered as (
    select parts.*, row_number() over (partition by parts.title order by parts.ord) as n
    from parts
  ),
  old as (
    select c.key, coalesce(c.title_en, c.title_bn) as title,
      case when c.title_en is not null then c.body_en else c.body_bn end as body,
      case when c.title_en is not null then 'en' else 'bn' end as lang,
      row_number() over (
        partition by coalesce(c.title_en, c.title_bn) order by c.source_page nulls first, c.created_at, c.key
      ) as n
    from public.content c
    where p_source is not null and c.knowledge_source = p_source
  )
  select numbered.ord, coalesce(numbered.title, old.title), numbered.body, numbered.lang,
    numbered.page, numbered.vector, old.key,
    case
      when old.key is null then 'new'
      when numbered.ord is null then 'gone'
      when old.body = numbered.body and old.lang = numbered.lang then 'same'
      else 'changed'
    end
  from numbered
  full join old on old.title = numbered.title and old.n = numbered.n
  order by numbered.ord nulls last, old.key;
$$;

revoke all on function public.ask_mu_knowledge_match (uuid, jsonb) from public, anon, authenticated;

-- Parts are checked once, here, for both the preview and the write
create function public.ask_mu_knowledge_check (p_source uuid, p_parts jsonb)
  returns void
  language plpgsql
  stable
  security definer
  set search_path = ''
as $$
begin
  if public.ask_mu_is_admin() is not true then
    raise exception 'ask_mu_not_allowed';
  end if;

  if jsonb_typeof(p_parts) is distinct from 'array'
    or jsonb_array_length(p_parts) not between 1 and 200
    or exists (
      select 1 from jsonb_array_elements(p_parts) p
      where jsonb_typeof(p) <> 'object'
        -- coalesce: a missing field is null, and null not between makes no row match
        or coalesce(char_length(btrim(p ->> 'title')), 0) not between 1 and 300
        or coalesce(char_length(btrim(p ->> 'body')), 0) not between 1 and 5000
        or coalesce(p ->> 'lang', '') not in ('en', 'bn')
        or coalesce((p ->> 'page')::integer, 1) not between 1 and 10000
    )
    or (p_source is not null and not exists (select 1 from public.knowledge_sources where id = p_source))
  then
    raise exception 'ask_mu_invalid_input';
  end if;
exception
  when data_exception then
    raise exception 'ask_mu_invalid_input';
end;
$$;

revoke all on function public.ask_mu_knowledge_check (uuid, jsonb) from public, anon, authenticated;

-- The preview: what sending these parts would do. Writes nothing.
-- Defaults, so the generated client types let the app leave p_source out for a new source
create function public.ask_mu_knowledge_preview (p_source uuid default null, p_parts jsonb default null)
  returns table (ord integer, title text, state text)
  language plpgsql
  stable
  security definer
  set search_path = ''
as $$
begin
  perform public.ask_mu_knowledge_check(p_source, p_parts);

  return query select m.ord, m.title, m.state from public.ask_mu_knowledge_match(p_source, p_parts) m;
end;
$$;

grant execute on function public.ask_mu_knowledge_preview (uuid, jsonb) to authenticated;

-- ----------------------------------------------------------------------------
-- The write: a new source (p_source null) or a new version of one. Each part carries its
-- vector (null when the model service was down; the loader fills it later).
-- ----------------------------------------------------------------------------
create function public.ask_mu_add_knowledge (
  p_source uuid default null,
  p_kind text default null,
  p_name text default null,
  p_url text default null,
  p_file_path text default null,
  p_parts jsonb default null
)
  returns jsonb
  language plpgsql
  security definer
  set search_path = ''
as $$
declare
  v_me uuid := (select auth.uid());
  v_source uuid := p_source;
  v_old public.knowledge_sources;
  v_part record;
  v_row public.content;
  v_key text;
  v_counts jsonb := '{"new": 0, "changed": 0, "same": 0, "gone": 0, "approved": 0}';
begin
  perform public.ask_mu_knowledge_check(p_source, p_parts);

  if v_source is null then
    insert into public.knowledge_sources (kind, name, url, file_path, added_by)
      values (p_kind, btrim(p_name), p_url, p_file_path, v_me)
      returning id into v_source;
  else
    select * into v_old from public.knowledge_sources where id = v_source for update;

    if v_old.kind is distinct from p_kind then
      raise exception 'ask_mu_invalid_input';
    end if;

    update public.knowledge_sources set
      name = btrim(p_name),
      url = p_url,
      file_path = p_file_path,
      updated_at = now()
    where id = v_source;
  end if;

  for v_part in select * from public.ask_mu_knowledge_match(p_source, p_parts) loop
    v_counts := jsonb_set(v_counts, array[v_part.state], to_jsonb((v_counts ->> v_part.state)::integer + 1));

    if v_part.state = 'same' then
      continue;
    end if;

    if v_part.state = 'gone' then
      insert into public.audit_log (actor, action, entity, entity_id, old_value, new_value)
        values (v_me, 'content.remove', 'content', v_part.key,
          (select jsonb_build_object('title_en', c.title_en, 'title_bn', c.title_bn,
            'last_reviewed_at', c.last_reviewed_at) from public.content c where c.key = v_part.key),
          null);
      delete from public.content where key = v_part.key;
      continue;
    end if;

    if v_part.state = 'new' then
      v_key := 'upload-' || replace(gen_random_uuid()::text, '-', '');

      insert into public.content (key, kind, title_en, body_en, title_bn, body_bn, source_url,
        knowledge_source, source_page)
      values (v_key, 'general',
        case when v_part.lang = 'en' then v_part.title end,
        case when v_part.lang = 'en' then v_part.body end,
        case when v_part.lang = 'bn' then v_part.title end,
        case when v_part.lang = 'bn' then v_part.body end,
        case when p_kind <> 'pdf' then p_url end,
        v_source, v_part.page);
    else
      -- Changed: the other language was written for the old text, so it goes too. The
      -- trigger audits the change and makes the row a draft again.
      v_key := v_part.key;

      update public.content set
        title_en = case when v_part.lang = 'en' then v_part.title end,
        body_en = case when v_part.lang = 'en' then v_part.body end,
        title_bn = case when v_part.lang = 'bn' then v_part.title end,
        body_bn = case when v_part.lang = 'bn' then v_part.body end,
        source_url = case when p_kind <> 'pdf' then p_url end,
        source_page = v_part.page
      where key = v_key;
    end if;

    -- After the text, because a change of text clears the vectors
    if v_part.vector is not null and jsonb_typeof(v_part.vector) = 'array' then
      update public.content set
        embedding_en = case when v_part.lang = 'en' then v_part.vector::text::extensions.vector end,
        embedding_bn = case when v_part.lang = 'bn' then v_part.vector::text::extensions.vector end
      where key = v_key;
    end if;

    select * into v_row from public.content where key = v_key;
    v_row := public.ask_mu_content_auto_approve(v_row, true);

    if v_row.auto_approved then
      update public.content set
        last_reviewed_at = v_row.last_reviewed_at,
        owner = v_row.owner,
        needs_review = false,
        auto_approved = true
      where key = v_key;
      v_counts := jsonb_set(v_counts, '{approved}', to_jsonb((v_counts ->> 'approved')::integer + 1));
    end if;
  end loop;

  insert into public.audit_log (actor, action, entity, entity_id, old_value, new_value)
    values (v_me, case when p_source is null then 'knowledge.add' else 'knowledge.version' end,
      'knowledge_sources', v_source::text,
      case when p_source is not null then jsonb_build_object('name', v_old.name, 'file_path', v_old.file_path) end,
      jsonb_build_object('name', btrim(p_name), 'kind', p_kind) || v_counts);

  return v_counts || jsonb_build_object(
    'source', v_source,
    -- The replaced PDF, for the app to delete from storage
    'old_file', case when v_old.file_path is distinct from p_file_path then v_old.file_path end
  );
exception
  when check_violation or not_null_violation or data_exception then
    raise exception 'ask_mu_invalid_input';
end;
$$;

grant execute on function public.ask_mu_add_knowledge (uuid, text, text, text, text, jsonb) to authenticated;

-- Removing a source takes its rows out of chat at once. Returns the PDF to delete.
create function public.ask_mu_remove_knowledge (p_source uuid)
  returns text
  language plpgsql
  security definer
  set search_path = ''
as $$
declare
  v_old public.knowledge_sources;
begin
  if public.ask_mu_is_admin() is not true then
    raise exception 'ask_mu_not_allowed';
  end if;

  select * into v_old from public.knowledge_sources where id = p_source for update;

  if not found then
    raise exception 'ask_mu_invalid_input';
  end if;

  insert into public.audit_log (actor, action, entity, entity_id, old_value, new_value)
    values ((select auth.uid()), 'knowledge.remove', 'knowledge_sources', p_source::text,
      jsonb_build_object('name', v_old.name, 'kind', v_old.kind,
        'rows', (select jsonb_agg(coalesce(c.title_en, c.title_bn) order by c.source_page, c.key)
          from public.content c where c.knowledge_source = p_source)),
      null);

  delete from public.knowledge_sources where id = p_source;

  return v_old.file_path;
end;
$$;

grant execute on function public.ask_mu_remove_knowledge (uuid) to authenticated;

-- The page's list: each source with how many rows it has and how many wait on Review
create function public.ask_mu_knowledge_sources ()
  returns table (
    id uuid,
    kind text,
    name text,
    url text,
    file_path text,
    added_by text,
    updated_at timestamptz,
    parts bigint,
    waiting bigint,
    languages text[]
  )
  language sql
  stable
  security definer
  set search_path = ''
as $$
  select s.id, s.kind, s.name, s.url, s.file_path, a.name::text, s.updated_at,
    count(c.key),
    count(c.key) filter (where c.last_reviewed_at is null and c.rejected_at is null),
    array_remove(array[
      case when bool_or(c.title_en is not null) then 'en' end,
      case when bool_or(c.title_bn is not null) then 'bn' end
    ], null)
  from public.knowledge_sources s
  left join public.accounts a on a.id = s.added_by
  left join public.content c on c.knowledge_source = s.id
  where public.ask_mu_is_admin()
  group by s.id, a.name
  order by s.updated_at desc;
$$;

grant execute on function public.ask_mu_knowledge_sources () to authenticated;

-- ----------------------------------------------------------------------------
-- Uploaded PDFs: public like notice files, because answers link to them. Only an admin
-- uploads, into their own folder; the app removes replaced and removed files.
-- ----------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('knowledge_files', 'knowledge_files', true, 10485760, array['application/pdf']);

create policy knowledge_files_upload on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'knowledge_files'
    and public.ask_mu_is_admin()
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

-- ----------------------------------------------------------------------------
-- Search returns where an uploaded row came from, so the card can name the file and page.
-- Otherwise as in 20261114100000_ask_mu_auto_approve.sql.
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
    source_name text,
    source_file text,
    source_page smallint,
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
    c.contact, c.source_url, c.needs_review, c.last_reviewed_at, c.auto_approved,
    s.name, s.file_path, c.source_page, m.score
  from public.content c
  left join public.knowledge_sources s on s.id = c.knowledge_source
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
