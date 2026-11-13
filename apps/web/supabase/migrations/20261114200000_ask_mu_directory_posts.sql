-- "who is the vice chancellor?" found no one: the directory matched a question's words
-- against names only, and a post lives in the row's "Designation:" line. Now a post counts
-- when every word of one of its parts is in the question ("Pro-Vice Chancellor & Professor"
-- has two parts), and the longest such part scores its word count. So "vice chancellor"
-- gives the Vice Chancellor 2 and the Pro-Vice Chancellor nothing, because "pro" is
-- missing, and "pro vice chancellor" gives the Pro-Vice Chancellor 3 and the VC 2. A word
-- may carry a Bangla case ending (উপাচার্যের), never another word's tail: উপ is not
-- উপাচার্য. Names are matched on the same words, split at punctuation as well as spaces:
-- split at spaces only, "কে?" was a 3-letter word and found এস কে শাহরিয়ার for every
-- Bangla "who is" question. Same signature and columns, so callers do not change.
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
    auto_approved boolean,
    score double precision
  )
  language sql
  stable
  set search_path = ''
as $$
  with named as (select public.ask_mu_departments_in(p_query) as office),
  asked as (
    select array_remove(
      regexp_split_to_array(lower(public.ask_mu_name_key(p_query)), '[\s.,;:!?।()/&"''-]+'),
      ''
    ) as words
  )
  select c.key, c.kind, c.topic, c.title_en, c.title_bn, c.body_en, c.body_bn, c.office,
    c.contact, c.source_url, c.needs_review, c.last_reviewed_at, c.auto_approved,
    m.score + p.words as score
  from public.content c
  cross join lateral (
    select coalesce(sum(w.hit), 0)::double precision
      + case when c.office in (select office from named) then 0.5 else 0 end as score
    from (
      select word, extensions.strict_word_similarity(
        word,
        public.ask_mu_name_key(concat_ws(' ', c.title_en, c.title_bn, array_to_string(c.tags, ' ')))
      ) as hit
      from asked, unnest(asked.words) as word
    ) w
    where (w.hit >= 0.33 and char_length(w.word) >= 4)
      or (w.hit = 1 and char_length(w.word) = 3)
  ) m
  cross join lateral (
    select coalesce(max(cardinality(part.words)), 0) as words
    from regexp_split_to_table(
      lower(public.ask_mu_name_key(concat_ws(E'\n',
        substring(c.body_en from 'Designation: ([^\n]+)'),
        substring(c.body_bn from 'পদবি: ([^\n]+)')))),
      '\s*[\n,&()]\s*|\s+(?:and|ও|এবং)\s+'
    ) as piece
    cross join lateral (
      select array_remove(regexp_split_to_array(piece, '[\s.:;/"''-]+'), '') as words
    ) part
    where cardinality(part.words) > 0
      and not exists (
        select 1 from unnest(part.words) as post(word)
        where not exists (
          select 1 from asked, unnest(asked.words) as said(word)
          where said.word = post.word
            or (starts_with(said.word, post.word)
              and substr(said.word, char_length(post.word) + 1) in ('ের', 'এর', 'র', 'কে'))
        )
      )
  ) p
  where c.kind = 'directory'
    and c.last_reviewed_at is not null
    and m.score + p.words > 0
  order by m.score + p.words desc, c.title_en
  limit p_limit;
$$;
