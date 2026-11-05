BEGIN;

select no_plan();

select tests.create_supabase_user('admin', 'nadmin@test.com');
select tests.create_supabase_user('staff', 'nstaff@test.com');
select tests.create_supabase_user('teacher', 'nteacher@test.com');
select tests.create_supabase_user('rep', 'nrep@test.com');
select tests.create_supabase_user('pending_rep', 'npending@test.com');
select tests.create_supabase_user('stu', 'nstu@test.com');

update public.ask_mu_profiles set role = 'admin', status = 'approved', onboarded_at = now()
  where account_id = tests.get_supabase_uid('admin');
update public.ask_mu_profiles set role = 'staff', status = 'approved', onboarded_at = now()
  where account_id = tests.get_supabase_uid('staff');
update public.ask_mu_profiles set role = 'teacher', status = 'approved', department = 'cse', onboarded_at = now()
  where account_id = tests.get_supabase_uid('teacher');
update public.ask_mu_profiles set role = 'class_rep', status = 'approved', department = 'cse', batch = '58', onboarded_at = now()
  where account_id = tests.get_supabase_uid('rep');
update public.ask_mu_profiles set role = 'class_rep', status = 'pending', department = 'cse', batch = '59', onboarded_at = now()
  where account_id = tests.get_supabase_uid('pending_rep');
update public.ask_mu_profiles set role = 'student', status = 'approved', department = 'cse', batch = '58', onboarded_at = now()
  where account_id = tests.get_supabase_uid('stu');

-- ---- Who may add a notice, and what trust it gets ---------------------------
select makerkit.authenticate_as('stu');
select throws_ok(
  $$ select public.ask_mu_add_notice('A student notice', 'general', 'whatsapp', current_date) $$,
  'ask_mu_not_allowed', 'an approved student cannot add a notice');

select makerkit.authenticate_as('pending_rep');
select throws_ok(
  $$ select public.ask_mu_add_notice('A pending notice', 'general', 'whatsapp', current_date) $$,
  'ask_mu_not_allowed', 'a Class Rep who is not approved cannot add a notice');

select makerkit.authenticate_as('rep');
select lives_ok(
  $$ select public.ask_mu_add_notice('Forwarded from the batch group', 'exam', 'whatsapp', current_date, 'Exam moved.', 'cse', '58') $$,
  'a Class Rep can forward a notice');
select throws_ok(
  $$ select public.ask_mu_add_notice('No channel named', 'general', 'manual', current_date) $$,
  'ask_mu_invalid_input', 'a Class Rep must name the channel it came from');

set local role postgres;
select is(
  (select trust::text from public.notices where title = 'Forwarded from the batch group'), 'unverified',
  'a forwarded notice stays Unverified');
select is(
  (select created_by_role::text from public.notices where title = 'Forwarded from the batch group'), 'class_rep',
  'the notice records the role that added it');
select is(
  (select s.kind::text from public.notice_sources ns
   join public.notices n on n.id = ns.notice_id join public.sources s on s.id = ns.source_id
   where n.title = 'Forwarded from the batch group'), 'whatsapp',
  'the notice lists the channel as its source');
select is(
  (select count(*) from public.audit_log a join public.notices n on n.id::text = a.entity_id
   where n.title = 'Forwarded from the batch group' and a.action = 'notice.add'
     and a.actor = tests.get_supabase_uid('rep')), 1::bigint,
  'adding a notice is written to the audit log');

select makerkit.authenticate_as('teacher');
select lives_ok(
  $$ select public.ask_mu_add_notice('CSE class moved', 'class_change', 'manual', current_date, null, 'cse', '58') $$,
  'a teacher can post to their own department');
select throws_ok(
  $$ select public.ask_mu_add_notice('EEE class moved', 'class_change', 'manual', current_date, null, 'eee') $$,
  'ask_mu_not_allowed', 'a teacher cannot post to another department');
select throws_ok(
  $$ select public.ask_mu_add_notice('Whole university', 'general', 'manual', current_date) $$,
  'ask_mu_not_allowed', 'a teacher cannot post university-wide');

select makerkit.authenticate_as('staff');
select lives_ok(
  $$ select public.ask_mu_add_notice('Office closed', 'general', 'manual', current_date) $$,
  'office staff can post');

set local role postgres;
select is(
  (select array_agg(trust::text order by title) from public.notices where title in ('CSE class moved', 'Office closed')),
  array['official', 'official'],
  'teacher and staff notices are Official');

-- ---- Validation ------------------------------------------------------------
select makerkit.authenticate_as('admin');
select throws_ok(
  $$ select public.ask_mu_add_notice('ab', 'general', 'manual', current_date) $$,
  'ask_mu_invalid_input', 'a title that is too short is refused');
select throws_ok(
  $$ select public.ask_mu_add_notice('Tomorrow notice', 'general', 'manual', current_date + 2) $$,
  'ask_mu_invalid_input', 'a future date is refused');
select throws_ok(
  $$ select public.ask_mu_add_notice('Bad batch', 'general', 'manual', current_date, null, null, 'abc') $$,
  'ask_mu_invalid_input', 'a batch that is not a number is refused');
select throws_ok(
  $$ select public.ask_mu_add_notice('Script link', 'general', 'manual', current_date, null, null, null, 'javascript:alert(1)') $$,
  'ask_mu_invalid_input', 'a javascript: link is refused');
select throws_ok(
  $$ select public.ask_mu_add_notice('Script file', 'general', 'manual', current_date, null, null, null, null, 'data:text/html,x') $$,
  'ask_mu_invalid_input', 'a data: file link is refused');
select throws_ok(
  $$ select public.ask_mu_add_notice('Website channel', 'general', 'website', current_date) $$,
  'ask_mu_invalid_input', 'the website is collected, never forwarded');
select lives_ok(
  $$ select public.ask_mu_add_notice('Plain notice', 'general', 'manual', current_date - 3, '   ', null, '', ' ') $$,
  'blank optional fields are accepted');

set local role postgres;
select is(
  (select (published_at at time zone 'Asia/Dhaka')::date from public.notices where title = 'Plain notice'),
  current_date - 3, 'an older notice keeps the date on the notice');
select is((select body from public.notices where title = 'Plain notice'), null, 'a blank body is stored as empty');

-- ---- Direct writes are closed, even for admin -------------------------------
select makerkit.authenticate_as('admin');
select throws_ok(
  $$ insert into public.notices (title, trust) values ('Direct', 'official') $$,
  '42501', null, 'admin cannot insert a notice directly');
select throws_ok(
  $$ update public.notices set trust = 'official' $$,
  '42501', null, 'admin cannot change trust directly');
select throws_ok(
  $$ delete from public.notices $$,
  '42501', null, 'admin cannot delete notices directly');

set local role postgres;
select throws_ok(
  $$ insert into public.notices (title, original_url) values ('Bad link', 'javascript:alert(1)') $$,
  '23514', null, 'the table itself refuses a link that is not http(s)');

-- ---- Search (FR-NTC-08): both Bangla encodings find the same notice ----------
insert into public.notices (title, body) values (U&'\09A8\09CB\099F\09BF\09B6 \09AC\09BF\09B6\09CD\09AC\09AC\09BF\09A6\09CD\09AF\09BE\09B2\09DF', 'x');
select is(
  (select count(*) from public.notices where title like U&'\09A8\09CB\099F\09BF\09B6 %' and search_text ilike '%' || normalize(U&'\09B2\09DF', nfc) || '%'),
  1::bigint, 'a search typed with the single-letter form finds the notice');
select is(
  (select count(*) from public.notices where title like U&'\09A8\09CB\099F\09BF\09B6 %' and search_text ilike '%' || normalize(U&'\09B2\09AF\09BC', nfc) || '%'),
  1::bigint, 'a search typed with the two-part form finds the same notice');

-- ---- Guests -----------------------------------------------------------------
set local role anon;
select lives_ok($$ select count(*) from public.notices $$, 'guests can read notices');
select is(
  (select name from public.ask_mu_notice_sources(
    (select id from public.notices where title = 'Forwarded from the batch group'))),
  'WhatsApp', 'guests can read the source name of a notice');
select throws_ok($$ select * from public.sources $$, '42501', null, 'guests still cannot read sources');
select throws_ok(
  $$ select public.ask_mu_add_notice('Guest notice', 'general', 'manual', current_date) $$,
  '42501', null, 'guests cannot add a notice');

-- ---- The file bucket --------------------------------------------------------
set local role postgres;
select is(
  (select file_size_limit from storage.buckets where id = 'notice_files'), 10485760::bigint,
  'the bucket allows 10 MB');
select is(
  (select allowed_mime_types from storage.buckets where id = 'notice_files'),
  array['application/pdf', 'image/jpeg', 'image/png', 'image/webp'],
  'the bucket allows only PDF and images');

select makerkit.authenticate_as('rep');
select lives_ok(
  format($$ insert into storage.objects (bucket_id, name) values ('notice_files', %L) $$,
    tests.get_supabase_uid('rep')::text || '/file.pdf'),
  'a Class Rep can upload to their own folder');
select throws_ok(
  format($$ insert into storage.objects (bucket_id, name) values ('notice_files', %L) $$,
    tests.get_supabase_uid('teacher')::text || '/file.pdf'),
  '42501', null, 'nobody can upload to someone else''s folder');

select makerkit.authenticate_as('stu');
select throws_ok(
  format($$ insert into storage.objects (bucket_id, name) values ('notice_files', %L) $$,
    tests.get_supabase_uid('stu')::text || '/file.pdf'),
  '42501', null, 'a student cannot upload');

-- ---- The notice stays when its author leaves --------------------------------
set local role postgres;
select lives_ok(
  format($$ delete from auth.users where id = %L $$, tests.get_supabase_uid('rep')),
  'a user who added a notice can delete their account');
select is(
  (select created_by_role::text from public.notices where title = 'Forwarded from the batch group'), 'class_rep',
  'the notice keeps the role after the account is gone');

select * from finish();
ROLLBACK;
