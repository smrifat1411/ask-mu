BEGIN;

select no_plan();

select tests.create_supabase_user('kadmin', 'kadmin@test.com');
select tests.create_supabase_user('kpending_admin', 'kpending@test.com');
select tests.create_supabase_user('kstaff', 'kstaff@test.com');
select tests.create_supabase_user('kteacher', 'kteacher@test.com');
select tests.create_supabase_user('kstu', 'kstu@test.com');
select tests.create_supabase_user('kleaver', 'kleaver@test.com');

update public.ask_mu_profiles set role = 'admin', status = 'approved', onboarded_at = now()
  where account_id in (tests.get_supabase_uid('kadmin'), tests.get_supabase_uid('kleaver'));
update public.ask_mu_profiles set role = 'admin', status = 'pending', onboarded_at = now()
  where account_id = tests.get_supabase_uid('kpending_admin');
update public.ask_mu_profiles set role = 'staff', status = 'approved', onboarded_at = now()
  where account_id = tests.get_supabase_uid('kstaff');
update public.ask_mu_profiles set role = 'teacher', status = 'approved', department = 'cse', onboarded_at = now()
  where account_id = tests.get_supabase_uid('kteacher');
update public.ask_mu_profiles set role = 'student', status = 'approved', department = 'cse', batch = '58', onboarded_at = now()
  where account_id = tests.get_supabase_uid('kstu');

insert into public.content (kind, key, topic, title_en, title_bn, body_en, body_bn, source_url) values
  ('admission', 'k-draft', 'fees', 'Draft fees', 'খসড়া ফি', 'Draft body', 'খসড়া লেখা', 'https://metrouni.edu.bd/a'),
  ('admission', 'k-approved', 'fees', 'Tuition fees', 'টিউশন ফি', 'Fees body', 'ফি লেখা', 'https://metrouni.edu.bd/b'),
  ('admission', 'k-changed', 'fees', 'Waiver', 'ছাড়', 'Waiver body', 'ছাড় লেখা', 'https://metrouni.edu.bd/c'),
  ('service', 'k-library', 'library', 'Library hours', 'গ্রন্থাগারের সময়', 'Hours body', 'সময় লেখা', 'https://metrouni.edu.bd/d'),
  ('service', 'k-no-topic', null, 'Campus map', 'ক্যাম্পাসের মানচিত্র', 'Map body', 'মানচিত্র লেখা', 'https://metrouni.edu.bd/e'),
  ('service', 'k-no-vector', 'fees', 'No vector', 'ভেক্টর নেই', 'Plain body', 'সাধারণ লেখা', 'https://metrouni.edu.bd/f');

update public.content
  set last_reviewed_at = now(), owner = tests.get_supabase_uid('kadmin')
  where key in ('k-approved', 'k-changed', 'k-library', 'k-no-topic', 'k-no-vector');
update public.content set needs_review = true where key = 'k-changed';

-- Three directions in a 384-long space, so the best row is known exactly
update public.content set embedding_en = ('[1,' || repeat('0,', 382) || '0]')::extensions.vector where key = 'k-approved';
update public.content set embedding_en = ('[0,0,1,' || repeat('0,', 380) || '0]')::extensions.vector,
  embedding_bn = ('[0,1,' || repeat('0,', 381) || '0]')::extensions.vector where key = 'k-changed';
update public.content set embedding_en = ('[1,' || repeat('0,', 382) || '0]')::extensions.vector where key = 'k-draft';
update public.content set embedding_en = ('[0,0,0,1,' || repeat('0,', 379) || '0]')::extensions.vector where key = 'k-library';
update public.content set embedding_en = ('[0,0,0,0,1,' || repeat('0,', 378) || '0]')::extensions.vector where key = 'k-no-topic';

select tests.rls_enabled('public', 'content');
select tests.rls_enabled('public', 'chat_unanswered');
select tests.rls_enabled('public', 'chat_reports');

-- ---- A draft is never public --------------------------------------------------
set local role anon;
select is(
  (select array_agg(key order by key) from public.content where key like 'k-%'),
  array['k-approved', 'k-changed', 'k-library', 'k-no-topic', 'k-no-vector'],
  'a guest sees approved rows and no draft');
select is(
  (select needs_review from public.content where key = 'k-changed'), true,
  'a row whose source changed stays public, and a guest can see the warning');
select lives_ok(
  $$ select key, title_bn, body_bn, source_url, needs_review, last_reviewed_at, source_changed_at, search_text from public.content $$,
  'a guest can read everything a page shows');
select throws_ok($$ select embedding_en from public.content $$, '42501', null, 'a guest cannot read a vector');
select throws_ok($$ select owner from public.content $$, '42501', null, 'a guest cannot read who owns a row');
select throws_ok($$ select source_hash from public.content $$, '42501', null, 'a guest cannot read the page hash');
select throws_ok($$ select * from public.content $$, '42501', null, 'select star is refused, so a page must name its columns');
reset role;

select tests.authenticate_as('kstu');
select is(
  (select count(*)::int from public.content where key = 'k-draft'), 0,
  'a student cannot see a draft');
select is(
  (select count(*)::int from public.content where key = 'k-approved'), 1,
  'a student sees an approved row');

select tests.authenticate_as('kpending_admin');
select is(
  (select count(*)::int from public.content where key = 'k-draft'), 0,
  'a role that is not approved cannot see a draft');

select tests.authenticate_as('kstaff');
select is((select count(*)::int from public.content where key = 'k-draft'), 1, 'staff see a draft');

select tests.authenticate_as('kteacher');
select is((select count(*)::int from public.content where key = 'k-draft'), 1, 'a teacher sees a draft');
select throws_ok($$ select embedding_en from public.content $$, '42501', null, 'staff cannot read a vector directly either');

set local role postgres;

-- ---- An approved row is complete ----------------------------------------------
select throws_ok(
  $$ insert into public.content (kind, key, title_en, body_en, body_bn, last_reviewed_at, owner)
     values ('service', 'k-half-title', 'Half', 'Half body', 'অর্ধেক লেখা', now(), tests.get_supabase_uid('kadmin')) $$,
  '23514', null, 'an approved row needs a Bangla title');
select throws_ok(
  $$ insert into public.content (kind, key, title_en, title_bn, body_en, last_reviewed_at, owner)
     values ('service', 'k-half', 'Half', 'অর্ধেক', 'Half body', now(), tests.get_supabase_uid('kadmin')) $$,
  '23514', null, 'an approved row needs a Bangla body');
select throws_ok(
  $$ insert into public.content (kind, key, title_en, title_bn, body_en, body_bn, last_reviewed_at)
     values ('service', 'k-no-owner', 'Half', 'অর্ধেক', 'Half body', 'অর্ধেক লেখা', now()) $$,
  '23514', null, 'an approved row needs an owner');
select lives_ok(
  $$ insert into public.content (kind, key, title_en) values ('service', 'k-rough', 'Only English') $$,
  'a draft may be incomplete');
select throws_ok(
  $$ update public.content set last_reviewed_at = now(), owner = tests.get_supabase_uid('kadmin') where key = 'k-rough' $$,
  '23514', null, 'a draft missing a language cannot be approved, whatever the path');
select throws_ok(
  $$ update public.content set source_url = 'javascript:alert(1)' where key = 'k-rough' $$,
  '23514', null, 'a source link must be http or https');

-- ---- Direct writes are closed, even for admin ----------------------------------
select tests.authenticate_as('kadmin');
select throws_ok(
  $$ insert into public.content (kind, key) values ('service', 'k-direct') $$,
  '42501', null, 'admin cannot insert content directly');
select throws_ok(
  $$ update public.content set body_en = 'Hacked' where key = 'k-approved' $$,
  '42501', null, 'admin cannot change content directly');
select throws_ok(
  $$ delete from public.content where key = 'k-approved' $$,
  '42501', null, 'admin cannot delete content directly');
select tests.authenticate_as('kstaff');
select throws_ok(
  $$ update public.content set last_reviewed_at = now() where key = 'k-draft' $$,
  '42501', null, 'staff cannot approve by writing the column');
set local role anon;
select throws_ok($$ delete from public.content $$, '42501', null, 'a guest cannot delete content');
set local role postgres;

-- ---- Review is admin only, and leaves a record ---------------------------------
set local role anon;
select throws_ok($$ select public.ask_mu_review_content('k-draft') $$, '42501', null, 'a guest cannot review');

select tests.authenticate_as('kstu');
select throws_ok($$ select public.ask_mu_review_content('k-draft') $$, 'ask_mu_not_allowed', 'a student cannot review');
select tests.authenticate_as('kstaff');
select throws_ok($$ select public.ask_mu_review_content('k-draft') $$, 'ask_mu_not_allowed', 'staff cannot review');
select tests.authenticate_as('kpending_admin');
select throws_ok($$ select public.ask_mu_review_content('k-draft') $$, 'ask_mu_not_allowed', 'a pending admin cannot review');

select tests.authenticate_as('kadmin');
select lives_ok($$ select public.ask_mu_review_content('k-draft') $$, 'admin approves a draft');
select lives_ok($$ select public.ask_mu_review_content('k-changed') $$, 'admin reviews a flagged row');
select throws_ok($$ select public.ask_mu_review_content('k-missing') $$, 'ask_mu_invalid_input', 'an unknown key is refused');
select throws_ok($$ select public.ask_mu_review_content('k-rough') $$, 'ask_mu_invalid_input', 'an incomplete row cannot be approved');

set local role postgres;
select is(
  (select owner from public.content where key = 'k-draft'), tests.get_supabase_uid('kadmin'),
  'the reviewer becomes the owner');
select ok(
  (select last_reviewed_at is not null from public.content where key = 'k-draft'),
  'review sets the date');
select is(
  (select needs_review from public.content where key = 'k-changed'), false,
  'review clears the warning');
select is(
  (select count(*)::int from public.audit_log
   where action = 'content.review' and entity = 'content' and entity_id = 'k-draft'
     and actor = tests.get_supabase_uid('kadmin') and old_value ->> 'last_reviewed_at' is null),
  1, 'approving a draft is written to the audit log');
select is(
  (select (old_value ->> 'needs_review')::boolean from public.audit_log
   where action = 'content.review' and entity_id = 'k-changed'),
  true, 'the audit log shows the state before review');

update public.content set last_reviewed_at = null, owner = null where key = 'k-draft';
update public.content set needs_review = true where key = 'k-changed';

-- ---- Changed text goes back to draft, whoever writes it -------------------------
set local role ask_mu_collector;
update public.content set source_hash = 'abc', source_checked_at = now(), needs_review = true where key = 'k-approved';
reset role;
select is(
  (select last_reviewed_at is not null and owner is not null and embedding_en is not null
   from public.content where key = 'k-approved'),
  true, 'a page check keeps the approval and the vector');
update public.content set needs_review = false where key = 'k-approved';

set local role ask_mu_collector;
update public.content set body_bn = 'নতুন লেখা' where key = 'k-approved';
reset role;
select is(
  (select row(last_reviewed_at, owner, embedding_en, embedding_bn)::text from public.content where key = 'k-approved'),
  '(,,,)', 'new text clears the approval, the owner and both vectors');

update public.content set last_reviewed_at = now(), owner = tests.get_supabase_uid('kadmin') where key = 'k-approved';
update public.content set embedding_en = ('[1,' || repeat('0,', 382) || '0]')::extensions.vector where key = 'k-approved';

set local role ask_mu_collector;
update public.content set contact = 'new@metrouni.edu.bd' where key = 'k-no-vector';
reset role;
select is(
  (select last_reviewed_at from public.content where key = 'k-no-vector'), null,
  'a new contact needs a review too, because readers are sent there');
update public.content set last_reviewed_at = now(), owner = tests.get_supabase_uid('kadmin') where key = 'k-no-vector';

update public.content set source_hash = 'old' where key = 'k-no-topic';
set local role ask_mu_collector;
update public.content set source_url = 'https://metrouni.edu.bd/moved' where key = 'k-no-topic';
reset role;
select is(
  (select source_hash from public.content where key = 'k-no-topic'), null,
  'a new source page starts with no hash, so its first check flags nothing');
update public.content set last_reviewed_at = now(), owner = tests.get_supabase_uid('kadmin') where key = 'k-no-topic';
update public.content set embedding_en = ('[0,0,0,0,1,' || repeat('0,', 378) || '0]')::extensions.vector where key = 'k-no-topic';

-- ---- An owner can delete their account ------------------------------------------
insert into public.content (kind, key, title_en, title_bn, body_en, body_bn, last_reviewed_at, owner)
  values ('service', 'k-orphan', 'Orphan', 'অনাথ', 'Orphan body', 'অনাথ লেখা', now(), tests.get_supabase_uid('kleaver'));

select lives_ok(
  $$ delete from auth.users where email = 'kleaver@test.com' $$,
  'a person who approved a row can still delete their account');
select is(
  (select owner from public.content where key = 'k-orphan'), tests.get_supabase_uid('kadmin'),
  'the row passes to the other approved admin and stays public (Batch 8 handover)');

-- ---- The collector reaches what its jobs need ------------------------------------
select ok(has_column_privilege('ask_mu_collector', 'public.content', 'body_bn', 'update'), 'a collector can load text');
select ok(has_column_privilege('ask_mu_collector', 'public.content', 'embedding_en', 'update'), 'a collector can fill a vector');
select ok(has_column_privilege('ask_mu_collector', 'public.content', 'needs_review', 'update'), 'a collector can flag a row');
select ok(not has_column_privilege('ask_mu_collector', 'public.content', 'last_reviewed_at', 'update'), 'a collector cannot approve');
select ok(not has_column_privilege('ask_mu_collector', 'public.content', 'last_reviewed_at', 'insert'), 'a collector cannot load a row as approved');
select ok(not has_column_privilege('ask_mu_collector', 'public.content', 'owner', 'update'), 'a collector cannot set an owner');
select ok(not has_column_privilege('ask_mu_collector', 'public.content', 'owner', 'select'), 'a collector cannot read an owner');
select ok(not has_table_privilege('ask_mu_collector', 'public.content', 'delete'), 'a collector cannot delete content');
select ok(not has_table_privilege('ask_mu_collector', 'public.chat_unanswered', 'select'), 'a collector cannot read questions');
select ok(not has_table_privilege('ask_mu_collector', 'public.chat_reports', 'select'), 'a collector cannot read reports');
select ok(not has_table_privilege('ask_mu_collector', 'public.chat_unanswered', 'delete'), 'a collector cannot delete a question itself');
select ok(not has_function_privilege('ask_mu_collector', 'public.ask_mu_review_content(text)', 'execute'), 'a collector cannot call review');
select ok(has_function_privilege('ask_mu_collector', 'public.ask_mu_purge_chat_logs()', 'execute'), 'a collector can run the purge');

set local role ask_mu_collector;
select throws_ok(
  $$ update public.content set last_reviewed_at = now() where key = 'k-draft' $$,
  '42501', null, 'a collector that tries to approve a row is refused');
reset role;

-- ---- Search is for the server, and finds approved rows only ------------------------
set local role anon;
select throws_ok(
  $$ select * from public.ask_mu_search_content(('[1,' || repeat('0,', 382) || '0]')::extensions.vector) $$,
  '42501', null, 'a guest cannot search content');
select throws_ok(
  $$ select * from public.ask_mu_search_directory('Rahman') $$,
  '42501', null, 'a guest cannot search the directory');
select tests.authenticate_as('kstaff');
select throws_ok(
  $$ select * from public.ask_mu_search_content(('[1,' || repeat('0,', 382) || '0]')::extensions.vector) $$,
  '42501', null, 'a signed-in user cannot search content');
select throws_ok(
  $$ select * from public.ask_mu_search_directory('Rahman') $$,
  '42501', null, 'a signed-in user cannot search the directory');

set local role service_role;
select is(
  (select array_agg(key) from public.ask_mu_search_content(('[1,' || repeat('0,', 382) || '0]')::extensions.vector, 'fees', 5)),
  array['k-approved', 'k-changed', 'k-no-topic'],
  'search is best first, leaves out the draft, and skips a row with no vector');
select is(
  (select round(score::numeric, 4) from public.ask_mu_search_content(('[1,' || repeat('0,', 382) || '0]')::extensions.vector, 'fees', 1)),
  1.0000, 'the same direction scores 1');
select is(
  (select key from public.ask_mu_search_content(('[0,1,' || repeat('0,', 381) || '0]')::extensions.vector, 'fees', 1)),
  'k-changed', 'a row scores the better of its two vectors, so a Bangla question meets Bangla text');
select is(
  (select needs_review from public.ask_mu_search_content(('[0,1,' || repeat('0,', 381) || '0]')::extensions.vector, 'fees', 1)),
  true, 'a flagged row is still found, and says so');
select is(
  (select array_agg(key order by key) from public.ask_mu_search_content(('[1,' || repeat('0,', 382) || '0]')::extensions.vector, 'library', 5)),
  array['k-library', 'k-no-topic'],
  'a topic narrows the search, and a row with no topic can always be found');
select is(
  (select count(*)::int from public.ask_mu_search_content(('[1,' || repeat('0,', 382) || '0]')::extensions.vector, null, 2)),
  2, 'the limit holds');
select is(
  (select count(*)::int from public.ask_mu_search_content(('[1,' || repeat('0,', 382) || '0]')::extensions.vector, null, 50)),
  (select count(*)::int from public.content where last_reviewed_at is not null and (embedding_en is not null or embedding_bn is not null)),
  'with no topic, every approved row with a vector can be found');
reset role;

-- ---- Directory search on real names, in both scripts --------------------------------
-- Most of these are names on the university's public pages. U&'' pins the bytes:
-- সৈয়দ is stored with composed U+09DF, বড়ুয়া with the two-letter form of ড় and য়.
insert into public.content (kind, key, topic, title_en, title_bn, body_en, body_bn, tags, last_reviewed_at, owner) values
  ('directory', 'k-basak', 'find_teacher', 'Prof. Dr. Suresh Ranjan Basak', 'প্রফেসর ড. সুরেশ রঞ্জন বসাক', 'Contact', 'যোগাযোগ', '{}', now(), tests.get_supabase_uid('kadmin')),
  ('directory', 'k-hoque', 'find_teacher', 'Prof. Dr. Mohammad Zahirul Hoque', 'প্রফেসর ড. মোহাম্মদ জহিরুল হক', 'Contact', 'যোগাযোগ', '{}', now(), tests.get_supabase_uid('kadmin')),
  ('directory', 'k-rahman', 'find_teacher', 'Prof. M. Habibur Rahman', 'প্রফেসর এম হাবিবুর রহমান', 'Contact', 'যোগাযোগ', '{}', now(), tests.get_supabase_uid('kadmin')),
  ('directory', 'k-hasan', 'find_teacher', 'Gazi Saiful Hasan', 'গাজী সাইফুল হাসান', 'Contact', 'যোগাযোগ', '{}', now(), tests.get_supabase_uid('kadmin')),
  ('directory', 'k-syed', 'find_teacher', 'Syed Moynul Islam', U&'\09B8\09C8\09DF\09A6 \09AE\09DF\09A8\09C1\09B2 \0987\09B8\09B2\09BE\09AE', 'Contact', 'যোগাযোগ', '{}', now(), tests.get_supabase_uid('kadmin')),
  ('directory', 'k-barua', 'find_teacher', 'Anindya Barua', U&'\0985\09A8\09BF\09A8\09CD\09A6\09CD\09AF \09AC\09A1\09BC\09C1\09AF\09BC\09BE', 'Contact', 'যোগাযোগ', '{}', now(), tests.get_supabase_uid('kadmin')),
  ('directory', 'k-utpal', 'find_teacher', 'Utpal Chakraborty', 'উৎপল চক্রবর্তী', 'Contact', 'যোগাযোগ', '{}', now(), tests.get_supabase_uid('kadmin')),
  ('directory', 'k-das', 'find_teacher', 'Bibek Das', 'বিবেক দাস', 'Contact', 'যোগাযোগ', '{}', now(), tests.get_supabase_uid('kadmin')),
  ('directory', 'k-shahriar', 'find_teacher', 'S. K. Shahriar', 'এস কে শাহরিয়ার', 'Contact', 'যোগাযোগ', '{}', now(), tests.get_supabase_uid('kadmin')),
  ('directory', 'k-exam', 'find_office', 'Controller of Examinations contact', 'পরীক্ষা নিয়ন্ত্রকের যোগাযোগ', 'Contact', 'যোগাযোগ', '{}', now(), tests.get_supabase_uid('kadmin')),
  ('directory', 'k-office', 'find_office', 'Library', 'গ্রন্থাগার', 'Contact', 'যোগাযোগ', '{librarian,books}', now(), tests.get_supabase_uid('kadmin'));

insert into public.content (kind, key, topic, title_en, title_bn, body_en, body_bn) values
  ('directory', 'k-hidden', 'find_teacher', 'Karim Uddin', 'করিম উদ্দিন', 'Contact', 'যোগাযোগ');

insert into public.content (kind, key, title_en, title_bn, body_en, body_bn, last_reviewed_at, owner) values
  ('service', 'k-not-a-person', 'Bashir Scholarship', 'বশির বৃত্তি', 'Body', 'লেখা', now(), tests.get_supabase_uid('kadmin'));

set local role service_role;

-- Both encodings, in both directions
select is(
  (select key from public.ask_mu_search_directory(U&'\09B8\09C8\09DF\09A6', 1)), 'k-syed',
  'composed য় finds a name stored composed');
select is(
  (select key from public.ask_mu_search_directory(U&'\09B8\09C8\09AF\09BC\09A6', 1)), 'k-syed',
  'two-letter য় finds a name stored composed');
select is(
  (select key from public.ask_mu_search_directory(U&'\09AC\09A1\09BC\09C1\09AF\09BC\09BE', 1)), 'k-barua',
  'two-letter ড় and য় find a name stored the same way');
select is(
  (select key from public.ask_mu_search_directory(U&'\09AC\09DC\09C1\09DF\09BE', 1)), 'k-barua',
  'composed ড় and য় find a name stored as two letters');
select is(
  (select key from public.ask_mu_search_directory(U&'\0989\09A4\09CD\200D\09AA\09B2', 1)), 'k-utpal',
  'older ta, hasanta, ZWJ finds a name written with khanda ta');
select is(
  (select round(score::numeric, 2) from public.ask_mu_search_directory(U&'\09B8\09C8\09DF\09A6', 1)),
  (select round(score::numeric, 2) from public.ask_mu_search_directory(U&'\09B8\09C8\09AF\09BC\09A6', 1)),
  'both encodings score the same');

-- Exact names and conjuncts
select is((select key from public.ask_mu_search_directory('রঞ্জন', 1)), 'k-basak', 'a Bangla name with a conjunct is found');
select is((select key from public.ask_mu_search_directory('মোহাম্মদ', 1)), 'k-hoque', 'a Bangla first name is found');
select is((select key from public.ask_mu_search_directory('হাবিবুর রহমান', 1)), 'k-rahman', 'two Bangla words are found');
select is((select key from public.ask_mu_search_directory('দাস', 1)), 'k-das', 'a 3-letter name is found when it is exact');
select is((select key from public.ask_mu_search_directory('জহিরুল হক', 1)), 'k-hoque', 'a two-letter surname does no harm beside a longer name');

-- Spelling mistakes in Bangla
select is((select key from public.ask_mu_search_directory('রহমন', 1)), 'k-rahman', 'a missing vowel sign still finds রহমান');
select is((select key from public.ask_mu_search_directory('জহিরল', 1)), 'k-hoque', 'a missing vowel sign still finds জহিরুল');
select is((select key from public.ask_mu_search_directory('মুহাম্মদ', 1)), 'k-hoque', 'the wrong vowel sign still finds মোহাম্মদ');
select is((select key from public.ask_mu_search_directory('সাইফল', 1)), 'k-hasan', 'a dropped vowel sign still finds সাইফুল');
select is((select key from public.ask_mu_search_directory('সৈযদ', 1)), 'k-syed', 'a missing nukta still finds সৈয়দ');
select is((select key from public.ask_mu_search_directory('চক্রবরতী', 1)), 'k-utpal', 'a broken conjunct still finds চক্রবর্তী');

-- Latin, with and without mistakes
select is((select key from public.ask_mu_search_directory('Rahman', 1)), 'k-rahman', 'a Latin name is found');
select is((select key from public.ask_mu_search_directory('rahman', 1)), 'k-rahman', 'case does not matter');
select is((select key from public.ask_mu_search_directory('Rahmn', 1)), 'k-rahman', 'a missing Latin letter still finds the name');
select is((select key from public.ask_mu_search_directory('Rahaman', 1)), 'k-rahman', 'a common Latin variant finds the name');
select is((select key from public.ask_mu_search_directory('Johirul', 1)), 'k-hoque', 'a Banglish spelling finds the name');

-- A name inside a message, and the best row first
select is((select key from public.ask_mu_search_directory('rahman sir er email ki?', 1)), 'k-rahman', 'a Banglish message finds the name in it');
select is((select key from public.ask_mu_search_directory('রহমান স্যারের নম্বর কত', 1)), 'k-rahman', 'a Bangla message finds the name in it');
select is((select key from public.ask_mu_search_directory('Zahirul Hoque', 1)), 'k-hoque', 'a full name ranks its own row first');
select is((select key from public.ask_mu_search_directory('books', 1)), 'k-office', 'a tag finds the office');
select is((select topic from public.ask_mu_search_directory('গ্রন্থাগার', 1)), 'find_office', 'a Bangla office name finds the office');

-- What must find nobody
select is((select count(*)::int from public.ask_mu_search_directory('মদ', 5)), 0, 'a piece of মোহাম্মদ is not a match, which plain pg_trgm scores 1.0');
select is((select count(*)::int from public.ask_mu_search_directory('জন', 5)), 0, 'a piece of রঞ্জন is not a match');
select is((select count(*)::int from public.ask_mu_search_directory('Bashir', 5)), 0, 'a name sharing only its start with Basak is not a match');
select is((select count(*)::int from public.ask_mu_search_directory('ইমেইল দাও', 5)), 0, 'দাও (give) does not find দাস');
select is((select count(*)::int from public.ask_mu_search_directory('বিভাগীয় প্রধান কে', 5)), 0, 'কে (who) does not find the initial in এস কে শাহরিয়ার');
select is((select count(*)::int from public.ask_mu_search_directory('head of department ke', 5)), 0, 'of does not find Controller of Examinations');
select is((select count(*)::int from public.ask_mu_search_directory('করিম', 5)), 0, 'a draft person is never found');
select is((select count(*)::int from public.ask_mu_search_directory('Scholarship', 5)), 0, 'a row that is not in the directory is not found');
select is((select count(*)::int from public.ask_mu_search_directory('নাসরিন', 5)), 0, 'another Bangla name finds nobody');
select is((select count(*)::int from public.ask_mu_search_directory('Tanvir', 5)), 0, 'another Latin name finds nobody');
select is((select count(*)::int from public.ask_mu_search_directory('sir er email ki', 5)), 0, 'a Banglish message with no name finds nobody');
select is((select count(*)::int from public.ask_mu_search_directory('স্যারের নম্বর কত', 5)), 0, 'a Bangla message with no name finds nobody');
select is((select count(*)::int from public.ask_mu_search_directory('', 5)), 0, 'an empty query finds nobody');
select is((select count(*)::int from public.ask_mu_search_directory(null, 5)), 0, 'a null query finds nobody');
select is((select count(*)::int from public.ask_mu_search_directory('Prof', 2)), 2, 'the limit holds');
reset role;

-- A locale that ended a word at a vowel sign would break the Bangla search, so this pins
-- it: হাবিবুর whole is 8 trigrams, and split at its vowel signs it would be 6.
select is(
  array_length(extensions.show_trgm(public.ask_mu_name_key('হাবিবুর')), 1), 8,
  'the database locale keeps vowel signs inside a word');
select is(
  array_length(extensions.show_trgm(public.ask_mu_name_key('রঞ্জন')), 1), 5,
  'the name key keeps a conjunct inside a word');
select is(
  public.ask_mu_name_key(U&'\09AE\09DF\09A8\09C1\09B2'), public.ask_mu_name_key(U&'\09AE\09AF\09BC\09A8\09C1\09B2'),
  'both encodings give one name key');
select ok(
  (select search_text from public.content where key = 'k-syed') = normalize((select search_text from public.content where key = 'k-syed'), nfc),
  'search_text is stored in NFC');

-- ---- Chat logs: the server writes, only admin reads ---------------------------------
set local role service_role;
insert into public.chat_unanswered (message, reason, topic, language, created_at) values
  ('older than a year', 'no_match', 'fees', 'english', now() - interval '1 year 1 minute'),
  ('exactly a year', 'no_match', 'fees', 'english', now() - interval '1 year'),
  ('almost a year', 'no_content', 'next_bus', 'banglish', now() - interval '1 year' + interval '1 minute'),
  ('today', 'service_down', null, null, now());
insert into public.chat_reports (message, answer, content_key, reason, created_at) values
  ('older report', 'old answer', 'k-approved', 'wrong', now() - interval '1 year 1 second'),
  ('new report', 'new answer', null, 'missed', now());
select throws_ok(
  $$ insert into public.chat_unanswered (message, reason) values ('x', 'made_up') $$,
  '23514', null, 'an unknown reason is refused');
select throws_ok($$ delete from public.chat_unanswered $$, '42501', null, 'the server cannot delete chat logs');
select throws_ok($$ select public.ask_mu_purge_chat_logs() $$, '42501', null, 'the purge is for the daily job');
reset role;

select is(
  (select count(*)::int from information_schema.columns
   where table_schema = 'public' and table_name in ('chat_unanswered', 'chat_reports')
     and column_name ~ 'user|account|session|address|ip|owner|email'),
  0, 'the chat logs have no column for a person');

set local role anon;
select throws_ok($$ select * from public.chat_unanswered $$, '42501', null, 'a guest cannot read questions');
select throws_ok($$ select * from public.chat_reports $$, '42501', null, 'a guest cannot read reports');
select throws_ok($$ insert into public.chat_unanswered (message, reason) values ('x', 'no_match') $$, '42501', null, 'a guest cannot write a question');
select throws_ok($$ insert into public.chat_reports (message) values ('x') $$, '42501', null, 'a guest cannot write a report');
select throws_ok($$ select public.ask_mu_purge_chat_logs() $$, '42501', null, 'a guest cannot run the purge');

select tests.authenticate_as('kstaff');
select is((select count(*)::int from public.chat_unanswered), 0, 'staff cannot read questions');
select is((select count(*)::int from public.chat_reports), 0, 'staff cannot read reports');
select throws_ok($$ insert into public.chat_reports (message) values ('x') $$, '42501', null, 'a signed-in user cannot write a report');
select throws_ok($$ select public.ask_mu_purge_chat_logs() $$, '42501', null, 'a signed-in user cannot run the purge');

select tests.authenticate_as('kadmin');
select is((select count(*)::int from public.chat_unanswered), 4, 'admin reads questions');
select is((select count(*)::int from public.chat_reports), 2, 'admin reads reports');
select throws_ok($$ delete from public.chat_reports $$, '42501', null, 'admin cannot delete a report');
select throws_ok($$ update public.chat_unanswered set message = 'x' $$, '42501', null, 'admin cannot change a question');

-- ---- Purge at the 1 year edge ---------------------------------------------------------
set local role ask_mu_collector;
select is(public.ask_mu_purge_chat_logs(), 2::bigint, 'the purge reports what it removed');
select is(public.ask_mu_purge_chat_logs(), 0::bigint, 'a second purge removes nothing');
reset role;

select is(
  (select array_agg(message order by created_at) from public.chat_unanswered),
  array['exactly a year', 'almost a year', 'today'],
  'a question goes once it is older than 1 year, and not before');
select is(
  (select array_agg(message) from public.chat_reports), array['new report'],
  'a report goes once it is older than 1 year');

-- ---- The page check in source health --------------------------------------------------
select is(
  (select count(*)::int from public.sources where kind = 'website' and name = 'MU Page Check'),
  1, 'the page check has its own source');

update public.sources set last_success_at = now() - interval '20 hours' where name = 'MU Page Check';
set local role anon;
select is(
  (select count(*)::int from public.ask_mu_sources_behind() where name = 'MU Page Check'),
  0, 'a daily check that ran 20 hours ago is not behind');
reset role;

update public.sources set last_success_at = now() - interval '27 hours' where name = 'MU Page Check';
set local role anon;
select is(
  (select count(*)::int from public.ask_mu_sources_behind() where name = 'MU Page Check'),
  1, 'a daily check that missed its run is behind');
reset role;

-- ---- What guests and signed-in users reach ----------------------------------------------
select is(
  (select array_agg(p.proname::text order by p.proname) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.proname in (
     'ask_mu_content_reset_review', 'ask_mu_name_key', 'ask_mu_purge_chat_logs',
     'ask_mu_review_content', 'ask_mu_search_content', 'ask_mu_search_directory')
     and has_function_privilege('authenticated', p.oid, 'execute')),
  array['ask_mu_review_content'],
  'of the new functions, a signed-in user reaches only review, which checks for admin itself');

select is(
  (select array_agg(c.relname::text order by c.relname) from pg_class c join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public' and c.relname in ('chat_reports', 'chat_unanswered')
     and has_any_column_privilege('anon', c.oid, 'select, insert, update, references')),
  null, 'anon reaches neither chat table');

select ok(
  not has_column_privilege('anon', 'public.content', 'embedding_bn', 'select')
    and not has_column_privilege('authenticated', 'public.content', 'embedding_bn', 'select'),
  'nobody reads a vector over the public API');

select * from finish();

ROLLBACK;
