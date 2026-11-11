/*
 * Ask MU: chat search knows departments (owner's report, 2026-11-11)
 * "cse faculty list?" found nobody, because directory search matched names only and never
 * the office. "cse" answered with the Masters list, because a three-letter question makes
 * a weak vector: Masters scored 0.647 and Honours, the row that holds CSE, 0.607. Writing
 * the full name into the question did not change that order, so the fix is the word itself.
 */

-- The names people use for a department: the short name in both scripts, and the
-- department's own words, which is how a content row such as the Honours list names it.
-- Offices are left out, because their contact rows already match by title.
create or replace function public.ask_mu_department_names ()
  returns table (office text, names text[])
  language sql
  immutable
  set search_path = ''
as $$
  values
    ('Department of Computer Science & Engineering', array['cse', 'সিএসই', 'computer science', 'কম্পিউটার সায়েন্স']),
    ('Department of Electrical & Electronic Engineering', array['eee', 'ইইই', 'electrical', 'ইলেকট্রিক্যাল']),
    ('Department of Software Engineering', array['swe', 'software', 'সফটওয়্যার']),
    ('Department of Data Science', array['data science', 'ডেটা সায়েন্স']),
    ('Department of Business Administration', array['bba', 'বিবিএ', 'business administration', 'বিজনেস অ্যাডমিনিস্ট্রেশন']),
    ('Department of Economics', array['economics', 'অর্থনীতি']),
    ('Department of English', array['english', 'ইংরেজি']),
    ('Department of Law & Justice', array['llb', 'll.b', 'এলএলবি', 'law', 'আইন'])
$$;

-- A name counts only as whole words: strict_word_similarity is 1 only when every trigram of
-- the name, word ends included, appears in one run of the text, so law is not in lawyer.
create or replace function public.ask_mu_departments_in (p_text text)
  returns setof text
  language sql
  stable
  set search_path = ''
as $$
  select d.office
  from public.ask_mu_department_names() d
  where exists (
    select 1
    from unnest(d.names) as name
    where extensions.strict_word_similarity(
      public.ask_mu_name_key(name), public.ask_mu_name_key(p_text)
    ) = 1
  );
$$;

grant execute on function public.ask_mu_department_names () to service_role;
grant execute on function public.ask_mu_departments_in (text) to service_role;

-- A row that names the department the question names moves up by 0.05, the chat's related
-- margin: enough to pass a row the vector put up to 0.05 ahead. It can lift a row over the
-- chat's 0.60 threshold only from 0.55, still above 0.54, where the held-out path of
-- measure_content.py stays at least 99% right. Only the named departments' names are
-- checked against each row, so a question that names none costs nothing extra.
drop function public.ask_mu_search_content (extensions.vector, text, integer);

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
    c.contact, c.source_url, c.needs_review, c.last_reviewed_at, m.score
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

-- As before, plus the department: a person in a department the query names gets 0.5. That
-- is less than one matching name word, so "Rahman CSE" still puts a Rahman from another
-- department above CSE's other people, and a question that names only a department ties
-- all its people, which the chat shows capped, with the Directory link.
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
  with named as (select public.ask_mu_departments_in(p_query) as office)
  select c.key, c.kind, c.topic, c.title_en, c.title_bn, c.body_en, c.body_bn, c.office,
    c.contact, c.source_url, c.needs_review, c.last_reviewed_at, m.score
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
