/*
 * Ask MU: knowledge base and chat logs (Batch 7)
 * The review flow for content, search for the server, and the two chat log tables.
 *
 * Approved means a person reviewed it: last_reviewed_at is the only mark, so a draft is
 * never public and chat never uses it. Like notices, content loses direct writes. Rows
 * arrive through the collector and are approved through ask_mu_review_content, so every
 * approval lands in audit_log.
 */

create extension if not exists vector with schema extensions;
create extension if not exists pg_trgm with schema extensions;

-- ----------------------------------------------------------------------------
-- Columns
-- A row scores the better of its two vectors, so a Bangla question can meet Bangla text.
-- The rows are few, so search is an exact scan with no index.
-- search_text is normalized for the reason given on notices.search_text.
-- Links must be http(s): source_url is rendered as href.
-- ----------------------------------------------------------------------------
alter table public.content
  add column topic text,
  add column embedding_en extensions.vector(384),
  add column embedding_bn extensions.vector(384),
  add column source_hash text,
  add column source_checked_at timestamptz,
  add column source_changed_at timestamptz,
  add column search_text text generated always as (
    normalize(
      coalesce(title_en, '') || ' ' || coalesce(title_bn, '') || ' '
        || coalesce(body_en, '') || ' ' || coalesce(body_bn, ''),
      nfc
    )
  ) stored,
  add constraint content_approved_complete check (
    last_reviewed_at is null or (
      title_en is not null and title_bn is not null
      and body_en is not null and body_bn is not null
      and owner is not null
    )
  ),
  add constraint content_source_url_http check (source_url ~* '^https?://');

comment on table public.content is 'Knowledge-base answers in Bangla and English. Approved rows are public, drafts are for staff.';
comment on column public.content.topic is 'A question topic from the AI spec. Null when no topic leads to the row, though search still finds it.';
comment on column public.content.last_reviewed_at is 'The only mark of approval. Null means draft.';
comment on column public.content.needs_review is 'The source page changed since review. The row stays public, with a warning.';
comment on column public.content.source_hash is 'Hash of the main text of source_url, from the last page check.';
comment on column public.content.search_text is 'Titles and bodies in NFC, for text search.';

-- The person approved the old text, so any change to what a reader sees makes a new draft,
-- whoever writes it. This lives here and not in the loader so the collector needs no write
-- on last_reviewed_at or owner: nothing but a review can approve a row.
-- An owner can also go when their account is deleted. The foreign key sets owner to null,
-- and without this the check above would refuse, and block the account deletion.
create or replace function public.ask_mu_content_reset_review ()
  returns trigger
  language plpgsql
  set search_path = ''
as $$
begin
  if (new.kind, new.topic, new.title_en, new.title_bn, new.body_en, new.body_bn,
      new.tags, new.office, new.contact, new.source_url)
    is distinct from
    (old.kind, old.topic, old.title_en, old.title_bn, old.body_en, old.body_bn,
      old.tags, old.office, old.contact, old.source_url)
  then
    new.last_reviewed_at := null;
    new.owner := null;
    new.embedding_en := null;
    new.embedding_bn := null;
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

create trigger content_reset_review
  before update on public.content
  for each row execute function public.ask_mu_content_reset_review ();

-- ----------------------------------------------------------------------------
-- Access
-- Readers get named columns, so the vectors, the page hash and the owner's user id stay
-- off the public read. This means select('*') is refused on content: name the columns.
-- Two policies, because anon may not execute ask_mu_is_staff.
-- ----------------------------------------------------------------------------
drop policy content_public_read on public.content;
drop policy content_staff_write on public.content;
revoke select, insert, update, delete on public.content from anon, authenticated;

grant select (
  id, kind, key, topic, title_en, title_bn, body_en, body_bn, tags, office, contact,
  source_url, trust, needs_review, last_reviewed_at, source_changed_at, search_text,
  created_at, updated_at
) on public.content to anon, authenticated;

create policy content_public_read on public.content
  for select to anon, authenticated using (last_reviewed_at is not null);
create policy content_staff_read on public.content
  for select to authenticated using (public.ask_mu_is_staff());

-- ----------------------------------------------------------------------------
-- Review (FR-KNW-05). The page for this comes in Batch 8. Until then
-- scripts/approve-content.sql does the same from the command line.
-- ----------------------------------------------------------------------------
create or replace function public.ask_mu_review_content (p_key text)
  returns void
  language plpgsql
  security definer
  set search_path = ''
as $$
declare
  v_reviewed_at timestamptz;
  v_needs_review boolean;
begin
  if public.ask_mu_is_admin() is not true then
    raise exception 'ask_mu_not_allowed';
  end if;

  select last_reviewed_at, needs_review into v_reviewed_at, v_needs_review
    from public.content
    where key = p_key
    for update;

  if not found then
    raise exception 'ask_mu_invalid_input';
  end if;

  update public.content
    set last_reviewed_at = now(), owner = (select auth.uid()), needs_review = false
    where key = p_key;

  insert into public.audit_log (actor, action, entity, entity_id, old_value, new_value)
    values ((select auth.uid()), 'content.review', 'content', p_key,
      jsonb_build_object('last_reviewed_at', v_reviewed_at, 'needs_review', v_needs_review),
      jsonb_build_object('last_reviewed_at', now(), 'needs_review', false));
exception
  when check_violation then
    raise exception 'ask_mu_invalid_input';
end;
$$;

grant execute on function public.ask_mu_review_content (text) to authenticated;

-- ----------------------------------------------------------------------------
-- Search, for the server only. A row with no vector cannot score, so it is not found.
-- A row with no topic is found whatever the topic, or nothing would ever reach it.
-- ----------------------------------------------------------------------------
create or replace function public.ask_mu_search_content (
  p_vector extensions.vector,
  p_topic text default null,
  p_limit integer default 3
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
    score double precision
  )
  language sql
  stable
  set search_path = ''
as $$
  select c.key, c.kind, c.topic, c.title_en, c.title_bn, c.body_en, c.body_bn, c.office,
    c.contact, c.source_url, c.needs_review, c.last_reviewed_at, m.score
  from public.content c
  cross join lateral (
    -- least skips a null, so a row missing one vector still scores on the other
    select 1 - least(
      c.embedding_en operator(extensions.<=>) p_vector,
      c.embedding_bn operator(extensions.<=>) p_vector
    ) as score
  ) m
  where c.last_reviewed_at is not null
    and m.score is not null
    and (p_topic is null or c.topic is null or c.topic = p_topic)
  order by m.score desc, c.key
  limit p_limit;
$$;

grant execute on function public.ask_mu_search_content (extensions.vector, text, integer) to service_role;

-- pg_trgm ends a word at anything the database locale does not call alphanumeric. Bangla
-- vowel signs stay in the word here, but hasanta, nukta, ZWJ and ZWNJ end it, so one name
-- becomes pieces, and a word that equals a piece scores 1.0: মদ against মোহাম্মদ.
-- NFC cannot help, because it takes য় ড় ঢ় apart, which puts a nukta inside the word.
-- Removing the four keeps each word whole. It also makes আব্দুর equal আবদুর, and সৈযদ
-- equal সৈয়দ, which are the spellings people type. Khanda ta becomes ta, because
-- older text writes it as ta, hasanta, ZWJ.
create or replace function public.ask_mu_name_key (p_text text)
  returns text
  language sql
  immutable
  set search_path = ''
as $$
  select translate(normalize(p_text, nfc), U&'\09CE\09CD\09BC\200C\200D', U&'\09A4');
$$;

grant execute on function public.ask_mu_name_key (text) to service_role;

-- The query can be a whole message, so each of its words is compared with the name on its
-- own, and more matching words rank higher. No row back means no hit.
-- 0.33 is where one wrong letter lands. On 141 real faculty names with simulated mistakes,
-- 0.3 found no more of them than 0.33 and let in Bashir for Basak, and 0.34 fell from 80%
-- found to 64%. A mistake it misses gets the office contact and the Directory link.
-- A 3-letter word must match exactly and a shorter one is ignored, or দাও ("give") finds
-- দাস, and কে ("who") finds the initial in এস কে শাহরিয়ার. On the question templates filled
-- with the real directory, that took messages with no name that still hit a row from 59%
-- to 18%, and names found from 89% to 88%.
create or replace function public.ask_mu_search_directory (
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
    score double precision
  )
  language sql
  stable
  set search_path = ''
as $$
  select c.key, c.kind, c.topic, c.title_en, c.title_bn, c.body_en, c.body_bn, c.office,
    c.contact, c.source_url, c.needs_review, c.last_reviewed_at, m.score
  from public.content c
  cross join lateral (
    select sum(w.hit)::double precision as score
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
    and m.score is not null
  order by m.score desc, c.title_en
  limit p_limit;
$$;

grant execute on function public.ask_mu_search_directory (text, integer) to service_role;

-- ----------------------------------------------------------------------------
-- Chat logs. Answered messages are never stored. These two hold no user id, address or
-- session (NFR-PRV-03), and the server masks emails and long digit runs before saving,
-- because people type their Student ID. The server writes, and only admin reads.
-- ----------------------------------------------------------------------------
create table if not exists public.chat_unanswered (
  id uuid primary key default extensions.uuid_generate_v4 (),
  message text not null,
  reason text not null check (reason in ('low_confidence', 'no_match', 'no_content', 'service_down')),
  topic text,
  language text check (language in ('english', 'bangla', 'banglish')),
  created_at timestamptz not null default now()
);

comment on table public.chat_unanswered is 'Questions chat could not answer, with no user identity. Deleted after 1 year.';

create table if not exists public.chat_reports (
  id uuid primary key default extensions.uuid_generate_v4 (),
  message text not null,
  answer text,
  content_key text,
  created_at timestamptz not null default now()
);

comment on table public.chat_reports is 'Answers people marked as wrong, with no user identity. Deleted after 1 year.';
comment on column public.chat_reports.content_key is 'The content row behind the answer. Null for a reply that came from no row.';

alter table public.chat_unanswered enable row level security;
alter table public.chat_reports enable row level security;
revoke all on public.chat_unanswered, public.chat_reports from anon, authenticated, service_role;
grant select, insert on public.chat_unanswered, public.chat_reports to service_role;
grant select on public.chat_unanswered, public.chat_reports to authenticated;

create index ix_chat_unanswered_created_at on public.chat_unanswered (created_at desc);
create index ix_chat_reports_created_at on public.chat_reports (created_at desc);

create policy chat_unanswered_admin_read on public.chat_unanswered
  for select to authenticated using (public.ask_mu_is_admin());
create policy chat_reports_admin_read on public.chat_reports
  for select to authenticated using (public.ask_mu_is_admin());

-- Definer, so the daily job can delete old rows without any right to read or delete them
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
  )
  select (select count(*) from unanswered) + (select count(*) from reports);
$$;

-- ----------------------------------------------------------------------------
-- The collector loads text, fills vectors and reports page checks. It gets no write on
-- last_reviewed_at or owner, no delete, and no read of who owns a row.
-- ----------------------------------------------------------------------------
grant select (
  id, key, kind, topic, title_en, title_bn, body_en, body_bn, tags, office, contact,
  source_url, embedding_en, embedding_bn, source_hash
) on public.content to ask_mu_collector;
grant insert (
  key, kind, topic, title_en, title_bn, body_en, body_bn, tags, office, contact, source_url
) on public.content to ask_mu_collector;
grant update (
  kind, topic, title_en, title_bn, body_en, body_bn, tags, office, contact, source_url,
  embedding_en, embedding_bn, needs_review, source_hash, source_checked_at, source_changed_at
) on public.content to ask_mu_collector;
grant execute on function public.ask_mu_purge_chat_logs () to ask_mu_collector;

-- ----------------------------------------------------------------------------
-- The daily page check reports to its own row, so a failing check shows in source health.
-- A source that runs once a day would count as behind for 23 hours of every day under the
-- one-hour rule, so a source may set its own window. 26 hours leaves one run room to be late.
-- ----------------------------------------------------------------------------
insert into public.sources (kind, name, url, config)
select 'website', 'MU Page Check', 'https://metrouni.edu.bd', '{"behind_after": "26 hours"}'
where not exists (
  select 1 from public.sources where kind = 'website' and name = 'MU Page Check'
);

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
  where s.is_active
    and (s.config ->> 'forwarded') is distinct from 'true'
    and (
      s.last_success_at is null
      or s.last_success_at < now() - coalesce((s.config ->> 'behind_after')::interval, interval '1 hour')
    )
  order by s.name;
$$;
