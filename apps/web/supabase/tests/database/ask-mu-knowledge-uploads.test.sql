BEGIN;

select no_plan();

select tests.create_supabase_user('kadmin', 'kadmin@test.com');
select tests.create_supabase_user('kstaff', 'kstaff@test.com');
select tests.create_supabase_user('kstu', 'kstu@test.com');

update public.ask_mu_profiles set role = 'admin', status = 'approved', onboarded_at = now()
  where account_id = tests.get_supabase_uid('kadmin');
update public.ask_mu_profiles set role = 'staff', status = 'approved', office = 'Library', onboarded_at = now()
  where account_id = tests.get_supabase_uid('kstaff');
update public.ask_mu_profiles set role = 'student', status = 'approved', department = 'cse', batch = '58',
  student_id = '222-115-779', onboarded_at = now()
  where account_id = tests.get_supabase_uid('kstu');

-- A vector the size of the embedder's, pointing one way
create temporary table v (x jsonb);
insert into v select jsonb_agg(case when i = 1 then 1 else 0 end) from generate_series(1, 384) i;
grant select on v to authenticated;

create temporary table parts (name text primary key, value jsonb);
insert into parts values
  ('first', jsonb_build_array(
    jsonb_build_object('title', 'Applying for a seat', 'body', 'Fill in the hostel form.', 'lang', 'en', 'page', 1, 'vector', (select x from v)),
    jsonb_build_object('title', 'হোস্টেলের নিয়ম', 'body', 'অতিথিরা কমন রুমে থাকবেন।', 'lang', 'bn', 'page', 2),
    jsonb_build_object('title', 'Leaving the hostel', 'body', 'Tell the warden in writing.', 'lang', 'en', 'page', 3))),
  -- The next version: the first part the same, the second changed, the third gone, one new
  ('second', jsonb_build_array(
    jsonb_build_object('title', 'Applying for a seat', 'body', 'Fill in the hostel form.', 'lang', 'en', 'page', 1),
    jsonb_build_object('title', 'হোস্টেলের নিয়ম', 'body', 'অতিথিরা শুধু কমন রুমে থাকবেন।', 'lang', 'bn', 'page', 2),
    jsonb_build_object('title', 'Hostel contacts', 'body', 'Ask the Student Affairs office.', 'lang', 'en', 'page', 4)));
grant select on parts to authenticated;

-- ---- Who may add -----------------------------------------------------------------
select ok(not has_table_privilege('anon', 'public.knowledge_sources', 'select'), 'guests cannot read sources');
select ok(not has_table_privilege('authenticated', 'public.knowledge_sources', 'insert'), 'nobody writes sources directly');

select tests.authenticate_as('kstaff');
select throws_ok(
  $$ select public.ask_mu_add_knowledge(null, 'text', 'Note', null, null, (select value from parts where name = 'first')) $$,
  'ask_mu_not_allowed', 'office staff cannot add knowledge');
select throws_ok(
  $$ select * from public.ask_mu_knowledge_preview(null, (select value from parts where name = 'first')) $$,
  'ask_mu_not_allowed', 'nor preview it');

select tests.authenticate_as('kstu');
select throws_ok(
  $$ select public.ask_mu_add_knowledge(null, 'text', 'Note', null, null, (select value from parts where name = 'first')) $$,
  'ask_mu_not_allowed', 'a student cannot add knowledge');

-- ---- What a part must hold ---------------------------------------------------------
select tests.authenticate_as('kadmin');
select throws_ok($$ select public.ask_mu_add_knowledge(null, 'text', 'Note', null, null, '[]') $$,
  'ask_mu_invalid_input', 'at least one part');
select throws_ok($$ select public.ask_mu_add_knowledge(null, 'text', 'Note', null, null, '[{"body": "No title", "lang": "en"}]') $$,
  'ask_mu_invalid_input', 'a part needs a title');
select throws_ok($$ select public.ask_mu_add_knowledge(null, 'text', 'Note', null, null, '[{"title": "T", "body": "B", "lang": "fr"}]') $$,
  'ask_mu_invalid_input', 'English or Bangla only');
select throws_ok($$ select public.ask_mu_add_knowledge(null, 'text', 'Note', null, null, '[{"title": "T", "body": "B", "lang": "en", "page": "two"}]') $$,
  'ask_mu_invalid_input', 'a page is a number');
select throws_ok($$ select public.ask_mu_add_knowledge(null, 'pdf', 'Guide.pdf', null, null, '[{"title": "T", "body": "B", "lang": "en"}]') $$,
  'ask_mu_invalid_input', 'a PDF source needs its file');
select throws_ok($$ select public.ask_mu_add_knowledge(null, 'page', 'A page', 'http://metrouni.edu.bd/x', null, '[{"title": "T", "body": "B", "lang": "en"}]') $$,
  'ask_mu_invalid_input', 'a link is https');
select throws_ok($$ select public.ask_mu_add_knowledge(null, 'text', 'Note', null, null, '[{"title": "T", "body": "B", "lang": "en", "vector": [1, 2]}]') $$,
  'ask_mu_invalid_input', 'a vector of the wrong length');

-- ---- A new source: each part a draft in its own language ---------------------------
select is(
  (select jsonb_agg(state order by ord) from public.ask_mu_knowledge_preview(null, (select value from parts where name = 'first'))),
  '["new", "new", "new"]', 'the preview of a new source: every part is new');

create temporary table added (result jsonb);
grant insert, select on added to authenticated;
insert into added select public.ask_mu_add_knowledge(null, 'pdf', 'Hostel guide.pdf', null,
  tests.get_supabase_uid('kadmin')::text || '/a.pdf', (select value from parts where name = 'first'));

select is((select result - 'source' from added),
  '{"new": 3, "changed": 0, "same": 0, "gone": 0, "approved": 0, "old_file": null}', 'three new parts');

set local role postgres;
create temporary table src as select (result ->> 'source')::uuid as id from added;
grant select on src to authenticated;

select is((select count(*)::int from public.content where knowledge_source = (select id from src)), 3, 'three rows');
select is(
  (select row(kind, title_en, title_bn, body_bn, source_page, source_url, last_reviewed_at)::text
    from public.content where title_en = 'Applying for a seat'),
  row('general'::public.ask_mu_content_kind, 'Applying for a seat', null::text, null::text, 1::smallint, null::text, null::timestamptz)::text,
  'an English part is an English-only draft, shown in chat only, with its page');
select is(
  (select row(title_en, title_bn)::text from public.content where title_bn = 'হোস্টেলের নিয়ম'),
  row(null::text, 'হোস্টেলের নিয়ম')::text, 'a Bangla part is a Bangla-only row');
select ok((select embedding_en is not null from public.content where title_en = 'Applying for a seat'), 'the vector sent goes in');
select ok((select embedding_en is null and embedding_bn is null from public.content where title_en = 'Leaving the hostel'),
  'a part sent without a vector waits for the loader');
select is((select count(*)::int from public.audit_log where action = 'knowledge.add' and actor = tests.get_supabase_uid('kadmin')),
  1, 'adding is audited');

-- ---- Review: one language is a whole row; half of one is not -----------------------
select tests.authenticate_as('kadmin');
select lives_ok(
  format($$ select public.ask_mu_review_content(%L) $$, (select key from public.content where title_en = 'Applying for a seat')),
  'an English-only row can be approved');
select lives_ok(
  format($$ select public.ask_mu_review_content(%L) $$, (select key from public.content where title_bn = 'হোস্টেলের নিয়ম')),
  'and a Bangla-only one');
select throws_ok(
  format($$ select public.ask_mu_edit_content(%L, 'Leaving', 'চলে যাওয়া', 'Tell the warden.', '') $$,
    (select key from public.content where title_en = 'Leaving the hostel')),
  'ask_mu_invalid_input', 'a Bangla title with no Bangla body is refused');
select lives_ok(
  format($$ select public.ask_mu_edit_content(%L, 'Leaving the hostel', '', 'Tell the warden in writing.', '') $$,
    (select key from public.content where title_en = 'Leaving the hostel')),
  'an edit may leave one language empty');
select throws_ok(
  format($$ select public.ask_mu_edit_content(%L, '', '', '', '') $$,
    (select key from public.content where title_en = 'Leaving the hostel')),
  'ask_mu_invalid_input', 'but not both');

-- ---- A new version: matched part by part -------------------------------------------
select is(
  (select jsonb_agg(jsonb_build_array(title, state) order by ord nulls last, title)
    from public.ask_mu_knowledge_preview((select id from src), (select value from parts where name = 'second'))),
  '[["Applying for a seat", "same"], ["হোস্টেলের নিয়ম", "changed"], ["Hostel contacts", "new"], ["Leaving the hostel", "gone"]]',
  'the preview shows what each part will do');

delete from added;
insert into added select public.ask_mu_add_knowledge((select id from src), 'pdf', 'Hostel guide.pdf', null,
  tests.get_supabase_uid('kadmin')::text || '/b.pdf', (select value from parts where name = 'second'));

select is((select result - 'source' from added),
  jsonb_build_object('new', 1, 'changed', 1, 'same', 1, 'gone', 1, 'approved', 0,
    'old_file', tests.get_supabase_uid('kadmin')::text || '/a.pdf'),
  'one of each, and the replaced file to delete');
select throws_ok(
  format($$ select public.ask_mu_add_knowledge(%L, 'page', 'Hostel guide', 'https://metrouni.edu.bd/h', null, (select value from parts where name = 'second')) $$,
    (select id from src)),
  'ask_mu_invalid_input', 'a source keeps its kind');

set local role postgres;
select ok((select last_reviewed_at is not null from public.content where title_en = 'Applying for a seat'),
  'the same text stays approved');
select is(
  (select row(body_bn, last_reviewed_at)::text from public.content where title_bn = 'হোস্টেলের নিয়ম'),
  row('অতিথিরা শুধু কমন রুমে থাকবেন।', null::timestamptz)::text, 'changed text is a draft again');
select is((select count(*)::int from public.content where title_en = 'Leaving the hostel'), 0, 'a part that is gone leaves');
select is((select count(*)::int from public.audit_log where action = 'content.remove'), 1, 'and its leaving is audited');
select is((select file_path from public.knowledge_sources where id = (select id from src)),
  tests.get_supabase_uid('kadmin')::text || '/b.pdf', 'the source points at the new file');

-- ---- With automatic approval on, the upload asks the rule itself -------------------
select tests.authenticate_as('kadmin');
select public.ask_mu_set_auto_approve(true);
delete from added;
insert into added select public.ask_mu_add_knowledge(null, 'telegram', 't.me/mu_example/1450',
  'https://t.me/mu_example/1450', null,
  '[{"title": "লাইব্রেরির নতুন সময়", "body": "পরীক্ষার সময় লাইব্রেরি সন্ধ্যা পর্যন্ত খোলা থাকবে।", "lang": "bn"}]');
select is((select (result ->> 'approved')::int from added), 1, 'the rule approves an uploaded part');

set local role postgres;
select is(
  (select row(auto_approved, owner, source_url)::text from public.content where title_bn = 'লাইব্রেরির নতুন সময়'),
  row(true, tests.get_supabase_uid('kadmin'), 'https://t.me/mu_example/1450')::text,
  'approved automatically under the admin who turned the rule on, with its link');
select is(
  (select count(*)::int from public.audit_log a join public.content c on c.key = a.entity_id
    where a.action = 'content.auto_approve' and c.title_bn = 'লাইব্রেরির নতুন সময়'),
  1, 'and audited like the loader''s');

select tests.authenticate_as('kadmin');
select lives_ok(
  format($$ select public.ask_mu_edit_content(%L, 'Hostel contacts', '', 'Ask the office.', '') $$,
    (select key from public.content where title_en = 'Hostel contacts')),
  'an admin edits a row while the rule is on');
set local role postgres;
select is((select last_reviewed_at from public.content where title_en = 'Hostel contacts'), null,
  'a person''s edit still waits for a person');
select tests.authenticate_as('kadmin');
select public.ask_mu_set_auto_approve(false);

-- ---- Search names the file and page ------------------------------------------------
set local role postgres;
select is(
  (select row(source_name, source_file, source_page)::text
    from public.ask_mu_search_content((select x::text::extensions.vector from v), null, 1)),
  row('Hostel guide.pdf', tests.get_supabase_uid('kadmin')::text || '/b.pdf', 1::smallint)::text,
  'search returns the source of an uploaded row');

-- ---- The list, and who sees it -----------------------------------------------------
select tests.authenticate_as('kadmin');
select is(
  (select row(parts, waiting, languages)::text from public.ask_mu_knowledge_sources() where name = 'Hostel guide.pdf'),
  row(3::bigint, 2::bigint, array['en', 'bn'])::text, 'the list counts parts, drafts and languages');
select is((select count(*)::int from public.knowledge_sources), 2, 'the admin reads the sources');
select tests.authenticate_as('kstaff');
select is((select count(*)::int from public.ask_mu_knowledge_sources()), 0, 'office staff get no list');
select is((select count(*)::int from public.knowledge_sources), 0, 'nor the table');

-- ---- Removing a source -------------------------------------------------------------
select throws_ok(format($$ select public.ask_mu_remove_knowledge(%L) $$, (select id from src)),
  'ask_mu_not_allowed', 'office staff cannot remove a source');
select tests.authenticate_as('kadmin');
select is(public.ask_mu_remove_knowledge((select id from src)),
  tests.get_supabase_uid('kadmin')::text || '/b.pdf', 'removing returns the file to delete');
set local role postgres;
select is((select count(*)::int from public.content where knowledge_source = (select id from src)), 0, 'its rows leave chat');
select is(
  (select jsonb_array_length(old_value -> 'rows') from public.audit_log where action = 'knowledge.remove'),
  3, 'the audit keeps the names of the rows it took');

-- ---- The bucket ----------------------------------------------------------------------
select is((select row(public, file_size_limit, allowed_mime_types)::text from storage.buckets where id = 'knowledge_files'),
  row(true, 10485760::bigint, array['application/pdf'])::text, 'public PDFs up to 10 MB');
select tests.authenticate_as('kadmin');
select lives_ok(
  format($$ insert into storage.objects (bucket_id, name) values ('knowledge_files', %L) $$,
    tests.get_supabase_uid('kadmin')::text || '/c.pdf'),
  'an admin uploads into their own folder');
select tests.authenticate_as('kstaff');
select throws_ok(
  format($$ insert into storage.objects (bucket_id, name) values ('knowledge_files', %L) $$,
    tests.get_supabase_uid('kstaff')::text || '/c.pdf'),
  '42501', null, 'office staff cannot upload');

select * from finish();

ROLLBACK;
