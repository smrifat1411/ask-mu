BEGIN;

select no_plan();

select tests.create_supabase_user('aadmin', 'aadmin@test.com');
select tests.create_supabase_user('aadmin2', 'aadmin2@test.com');
select tests.create_supabase_user('astaff', 'astaff@test.com');
select tests.create_supabase_user('astaff_other', 'astaff_other@test.com');
select tests.create_supabase_user('ateacher', 'ateacher@test.com');
select tests.create_supabase_user('ateacher_eee', 'ateacher_eee@test.com');
select tests.create_supabase_user('arep', 'arep@test.com');
select tests.create_supabase_user('astu', 'astu@test.com');

update public.ask_mu_profiles set role = 'admin', status = 'approved', onboarded_at = now()
  where account_id in (tests.get_supabase_uid('aadmin'), tests.get_supabase_uid('aadmin2'));
update public.ask_mu_profiles set role = 'staff', status = 'approved', office = 'Library', onboarded_at = now()
  where account_id = tests.get_supabase_uid('astaff');
update public.ask_mu_profiles set role = 'staff', status = 'approved', office = 'Admission Office', onboarded_at = now()
  where account_id = tests.get_supabase_uid('astaff_other');
update public.ask_mu_profiles set role = 'teacher', status = 'approved', department = 'cse', onboarded_at = now()
  where account_id = tests.get_supabase_uid('ateacher');
update public.ask_mu_profiles set role = 'teacher', status = 'approved', department = 'eee', onboarded_at = now()
  where account_id = tests.get_supabase_uid('ateacher_eee');
update public.ask_mu_profiles set role = 'class_rep', status = 'approved', department = 'cse', batch = '58', onboarded_at = now()
  where account_id = tests.get_supabase_uid('arep');
update public.ask_mu_profiles set role = 'student', status = 'approved', department = 'cse', batch = '58',
  student_id = '222-115-777', onboarded_at = now()
  where account_id = tests.get_supabase_uid('astu');

insert into public.content (kind, key, topic, title_en, title_bn, body_en, body_bn, office, source_url) values
  ('service', 'a-library', 'library', 'Library hours', 'গ্রন্থাগারের সময়', 'Open 9 to 5.', 'সকাল ৯টা থেকে ৫টা।', 'Library', 'https://metrouni.edu.bd/a'),
  ('admission', 'a-fees', 'fees', 'Fees', 'ফি', 'Tk 25,000.', '২৫,০০০ টাকা।', 'Admission Office', 'https://metrouni.edu.bd/b'),
  ('service', 'a-no-office', null, 'Campus map', 'মানচিত্র', 'Map.', 'মানচিত্র।', null, 'https://metrouni.edu.bd/c');

-- ---- Office staff review their own office only (FR-ADM-02) -----------------------
select tests.authenticate_as('astaff');
select lives_ok($$ select public.ask_mu_review_content('a-library') $$, 'staff approve a row of their office');
select throws_ok($$ select public.ask_mu_review_content('a-fees') $$, 'ask_mu_not_allowed', 'staff cannot approve another office');
select throws_ok($$ select public.ask_mu_review_content('a-no-office') $$, 'ask_mu_not_allowed', 'a row with no office is admin only');
select throws_ok($$ select public.ask_mu_reject_content('a-fees') $$, 'ask_mu_not_allowed', 'staff cannot reject another office');
select throws_ok(
  $$ select public.ask_mu_edit_content('a-fees', 'Fees', 'ফি', 'Free.', 'বিনামূল্যে।') $$,
  'ask_mu_not_allowed', 'staff cannot edit another office');

select tests.authenticate_as('ateacher');
select throws_ok($$ select public.ask_mu_review_content('a-fees') $$, 'ask_mu_not_allowed', 'a teacher reviews no content');
select tests.authenticate_as('astu');
select throws_ok($$ select public.ask_mu_review_content('a-missing') $$, 'ask_mu_not_allowed', 'a student learns nothing about keys');

set local role postgres;
select is(
  (select owner from public.content where key = 'a-library'), tests.get_supabase_uid('astaff'),
  'the staff reviewer becomes the owner');

-- ---- Edit: new text, a new draft, with the vectors put back ---------------------
select tests.authenticate_as('astaff');
select lives_ok(
  format($$ select public.ask_mu_edit_content('a-library', 'Library hours', 'গ্রন্থাগারের সময়',
    'Open 9 to 6.', 'সকাল ৯টা থেকে ৬টা।', ' library@metrouni.edu.bd ',
    %L::extensions.vector, %L::extensions.vector) $$,
    '[1,' || repeat('0,', 382) || '0]', '[0,1,' || repeat('0,', 381) || '0]'),
  'staff edit a row of their office');
select throws_ok(
  $$ select public.ask_mu_edit_content('a-library', 'Library hours', '', 'Open.', 'খোলা।') $$,
  'ask_mu_invalid_input', 'an edit cannot empty a language');
select throws_ok(
  $$ select public.ask_mu_edit_content('a-library', 'Library hours', 'সময়', 'Open.', 'খোলা।', null, '[1,2,3]') $$,
  'ask_mu_invalid_input', 'a vector of the wrong length is refused');
select throws_ok(
  $$ select public.ask_mu_edit_content('a-library', 'Library hours', 'সময়', repeat('x', 5001), 'খোলা।') $$,
  'ask_mu_invalid_input', 'a body over 5,000 characters is refused');

set local role postgres;
select is(
  (select row(body_en, contact, last_reviewed_at, owner)::text from public.content where key = 'a-library'),
  '("Open 9 to 6.",library@metrouni.edu.bd,,)',
  'an edit saves trimmed text and goes back to draft');
select ok(
  (select edited_at is not null and embedding_en is not null and embedding_bn is not null
   from public.content where key = 'a-library'),
  'an edit is marked, and the new vectors survive the reset');
select is(
  (select row(actor, old_value, new_value)::text from public.audit_log
   where action = 'content.change' and entity_id = 'a-library'),
  row(tests.get_supabase_uid('astaff'),
    jsonb_build_object('body_bn', 'সকাল ৯টা থেকে ৫টা।', 'body_en', 'Open 9 to 5.', 'contact', null,
      'last_reviewed_at', now()),
    jsonb_build_object('body_bn', 'সকাল ৯টা থেকে ৬টা।', 'body_en', 'Open 9 to 6.',
      'contact', 'library@metrouni.edu.bd', 'last_reviewed_at', null))::text,
  'the audit keeps who edited and only the fields that changed');

-- ---- Reject: off the queue and off the public pages ------------------------------
select tests.authenticate_as('aadmin');
select lives_ok($$ select public.ask_mu_review_content('a-fees') $$, 'admin approves any office');
select lives_ok($$ select public.ask_mu_reject_content('a-fees') $$, 'admin rejects an approved row');
set local role postgres;
select is(
  (select row(last_reviewed_at, owner, rejected_at is not null)::text from public.content where key = 'a-fees'),
  '(,,t)', 'a rejected row is no longer public');
select is(
  (select count(*)::int from public.audit_log where action = 'content.reject' and entity_id = 'a-fees'),
  1, 'rejecting is written to the audit log');

-- The collector signs in with no user, so this one must not keep the admin's
select tests.clear_authentication();
set local role ask_mu_collector;
update public.content set body_en = 'Tk 26,000.' where key = 'a-fees';
reset role;
select is(
  (select rejected_at from public.content where key = 'a-fees'), null,
  'new text from the files brings a rejected row back to the queue');
select is(
  (select actor from public.audit_log where action = 'content.change' and entity_id = 'a-fees'), null,
  'a change by the loader is audited with no person');

select tests.authenticate_as('aadmin');
select lives_ok($$ select public.ask_mu_reject_content('a-fees') $$, 'admin rejects the row again');
select lives_ok($$ select public.ask_mu_review_content('a-fees') $$, 'approving a rejected row clears the rejection');
set local role postgres;
select is((select rejected_at from public.content where key = 'a-fees'), null, 'the approved row is not rejected');

-- ---- Unverified notices (FR-ADM-03) ------------------------------------------------
insert into public.notices (id, title, category, department, trust, attachment_url) values
  ('00000000-0000-0000-0000-00000000a001', 'CSE class moved', 'class_change', 'cse', 'unverified',
    'http://127.0.0.1:54321/storage/v1/object/public/notice_files/x/a.pdf'),
  ('00000000-0000-0000-0000-00000000a002', 'EEE lab moved', 'class_change', 'eee', 'unverified', null),
  ('00000000-0000-0000-0000-00000000a003', 'Holiday', 'holiday', null, 'official', null),
  ('00000000-0000-0000-0000-00000000a004', 'For everyone', 'general', null, 'unverified', null);

select tests.authenticate_as('ateacher');
select is(
  (select array_agg(title order by title) from public.ask_mu_unverified_notices()),
  array['CSE class moved'], 'a teacher sees the Unverified notices of their department only');
select throws_ok(
  $$ select public.ask_mu_verify_notice('00000000-0000-0000-0000-00000000a002') $$,
  'ask_mu_not_allowed', 'a teacher cannot verify another department');
select throws_ok(
  $$ select public.ask_mu_verify_notice('00000000-0000-0000-0000-00000000a004') $$,
  'ask_mu_not_allowed', 'a notice for everyone needs staff or admin');
select lives_ok(
  $$ select public.ask_mu_verify_notice('00000000-0000-0000-0000-00000000a001') $$,
  'a teacher verifies a notice of their department');
select throws_ok(
  $$ select public.ask_mu_verify_notice('00000000-0000-0000-0000-00000000a003') $$,
  'ask_mu_not_allowed', 'an Official notice is not in the queue');

select tests.authenticate_as('arep');
select is((select count(*)::int from public.ask_mu_unverified_notices()), 0, 'a Class Rep has no notice queue');
select throws_ok(
  $$ select public.ask_mu_reject_notice('00000000-0000-0000-0000-00000000a002') $$,
  'ask_mu_not_allowed', 'a Class Rep cannot reject a notice');

select tests.authenticate_as('astaff');
select is(
  public.ask_mu_reject_notice('00000000-0000-0000-0000-00000000a004'), null,
  'staff reject a notice for everyone, and there is no file to remove');

select tests.authenticate_as('ateacher_eee');
select lives_ok(
  $$ select public.ask_mu_reject_notice('00000000-0000-0000-0000-00000000a002') $$,
  'a teacher rejects a notice of their department');

-- A file is handed back for removal only from the poster's own folder, and only when
-- no other notice links it
set local role postgres;
insert into public.notices (id, title, category, trust, created_by, attachment_url) values
  ('00000000-0000-0000-0000-00000000a005', 'Own file', 'general', 'unverified', tests.get_supabase_uid('arep'),
    'http://127.0.0.1:54321/storage/v1/object/public/notice_files/' || tests.get_supabase_uid('arep') || '/f.pdf'),
  ('00000000-0000-0000-0000-00000000a006', 'Borrowed file', 'general', 'unverified', tests.get_supabase_uid('arep'),
    'http://127.0.0.1:54321/storage/v1/object/public/notice_files/' || tests.get_supabase_uid('astaff') || '/g.pdf'),
  ('00000000-0000-0000-0000-00000000a007', 'Shared file', 'general', 'unverified', tests.get_supabase_uid('arep'),
    'http://127.0.0.1:54321/storage/v1/object/public/notice_files/' || tests.get_supabase_uid('arep') || '/h.pdf'),
  ('00000000-0000-0000-0000-00000000a008', 'Same file', 'general', 'official', tests.get_supabase_uid('arep'),
    'http://127.0.0.1:54321/storage/v1/object/public/notice_files/' || tests.get_supabase_uid('arep') || '/h.pdf');
select tests.authenticate_as('astaff');
select is(
  public.ask_mu_reject_notice('00000000-0000-0000-0000-00000000a005'),
  'http://127.0.0.1:54321/storage/v1/object/public/notice_files/' || tests.get_supabase_uid('arep') || '/f.pdf',
  'the poster''s own file is handed back for removal');
select is(
  public.ask_mu_reject_notice('00000000-0000-0000-0000-00000000a006'), null,
  'a link to someone else''s file is never handed back');
select is(
  public.ask_mu_reject_notice('00000000-0000-0000-0000-00000000a007'), null,
  'a file another notice still links is kept');

set local role postgres;
select is(
  (select trust::text from public.notices where id = '00000000-0000-0000-0000-00000000a001'),
  'official', 'a verified notice is Official');
select is(
  (select count(*)::int from public.notices where id in
    ('00000000-0000-0000-0000-00000000a002', '00000000-0000-0000-0000-00000000a004')),
  0, 'a rejected notice is deleted');
select is(
  (select old_value ->> 'title' from public.audit_log
   where action = 'notice.reject' and entity_id = '00000000-0000-0000-0000-00000000a002'),
  'EEE lab moved', 'the audit keeps the whole rejected notice');
select is(
  (select count(*)::int from public.audit_log
   where action = 'notice.verify' and actor = tests.get_supabase_uid('ateacher')),
  1, 'verifying is written to the audit log');

-- ---- Unanswered questions and reports are admin only (FR-ADM-04, 06) --------------
insert into public.chat_unanswered (id, message, reason) values
  ('00000000-0000-0000-0000-00000000b001', 'hostel fee koto', 'no_match');
insert into public.chat_reports (id, message, answer) values
  ('00000000-0000-0000-0000-00000000c001', 'library time', 'Open 9 to 5.');

select tests.authenticate_as('astaff');
select throws_ok(
  $$ select public.ask_mu_assign_unanswered('00000000-0000-0000-0000-00000000b001', 'fees') $$,
  'ask_mu_not_allowed', 'staff cannot assign a topic');
select throws_ok(
  $$ select public.ask_mu_set_report_status('00000000-0000-0000-0000-00000000c001', 'fixed') $$,
  'ask_mu_not_allowed', 'staff cannot close a report');

select tests.authenticate_as('aadmin');
select lives_ok(
  $$ select public.ask_mu_assign_unanswered('00000000-0000-0000-0000-00000000b001', 'clubs') $$,
  'a topic added in Batch 15 is accepted');
select lives_ok(
  $$ select public.ask_mu_assign_unanswered('00000000-0000-0000-0000-00000000b001', 'fees') $$,
  'admin assigns a topic');
select throws_ok(
  $$ select public.ask_mu_assign_unanswered('00000000-0000-0000-0000-00000000b001', 'hostel') $$,
  'ask_mu_invalid_input', 'a topic outside the 32 is refused');
select lives_ok(
  $$ select public.ask_mu_set_report_status('00000000-0000-0000-0000-00000000c001', 'fixed') $$,
  'admin closes a report');
select throws_ok(
  $$ select public.ask_mu_set_report_status('00000000-0000-0000-0000-00000000c001', 'gone') $$,
  'ask_mu_invalid_input', 'an unknown status is refused');
select throws_ok(
  $$ select public.ask_mu_set_report_status('00000000-0000-0000-0000-00000000c099', 'fixed') $$,
  'ask_mu_invalid_input', 'an unknown report is refused');

set local role postgres;
select is(
  (select row(assigned_topic, (select status from public.chat_reports where id = '00000000-0000-0000-0000-00000000c001'))::text
   from public.chat_unanswered where id = '00000000-0000-0000-0000-00000000b001'),
  '(fees,fixed)', 'the topic and the status are saved');
select is(
  (select count(*)::int from public.audit_log
   where action in ('unanswered.assign', 'report.status') and new_value::text like '%koto%'),
  0, 'the audit never copies chat text');

-- ---- Admin reads: sources, users, offices, audit -----------------------------------
select tests.authenticate_as('astaff');
select is((select count(*)::int from public.ask_mu_source_health()), 0, 'staff see no source health');
select is((select count(*)::int from public.ask_mu_admin_users()), 0, 'staff see no user list');
select is((select count(*)::int from public.ask_mu_audit_entries()), 0, 'staff see no audit entries');
select is((select count(*)::int from public.ask_mu_content_offices()), 0, 'staff see no office list');
set local role anon;
select throws_ok($$ select * from public.ask_mu_source_health() $$, '42501', null, 'a guest cannot call source health');

select tests.authenticate_as('aadmin');
select is(
  (select behind from public.ask_mu_source_health() where name = 'Posted on Ask MU'),
  false, 'a forwarded channel is never behind');
select is(
  (select behind from public.ask_mu_source_health() where name = 'MU Website Notices'),
  true, 'a collector that never ran is behind');
select is(
  (select array_agg(email order by email) from public.ask_mu_admin_users('777')),
  array['astu@test.com'], 'admin finds a person by part of their Student ID');
select is(
  (select array_agg(email order by email collate "C") from public.ask_mu_admin_users('ASTAFF')),
  array['astaff@test.com', 'astaff_other@test.com'], 'search ignores case');
select is((select count(*)::int from public.ask_mu_admin_users('%')), 0, 'a percent sign is a plain letter');
select is((select count(*)::int from public.ask_mu_admin_users(null, 0, 2)), 2, 'a page holds the limit asked for');
select is(
  (select array_agg(o order by o) from public.ask_mu_content_offices() o),
  array['Admission Office', 'Library'], 'admin picks an office from the content');
select is(
  (select count(*)::int from public.ask_mu_audit_entries(null, 3)), 3, 'audit entries come a page at a time');
select ok(
  (select bool_and(id < (select max(id) from public.ask_mu_audit_entries()))
   from public.ask_mu_audit_entries((select max(id) from public.ask_mu_audit_entries()))),
  'the next page starts below the last id');
select is(
  (select actor_email from public.ask_mu_audit_entries() where action = 'notice.verify'),
  'ateacher@test.com', 'the audit page shows who acted');

-- ---- Office is set by admin, and only staff keep one ------------------------------
select lives_ok(
  format($$ select public.ask_mu_admin_update_profile(%L, p_office => 'Admission Office') $$, tests.get_supabase_uid('astaff')),
  'admin moves staff to another office');
select lives_ok(
  format($$ select public.ask_mu_admin_update_profile(%L, 'staff', p_office => 'Library') $$, tests.get_supabase_uid('ateacher_eee')),
  'admin makes a teacher office staff');
select lives_ok(
  format($$ select public.ask_mu_admin_update_profile(%L, 'teacher') $$, tests.get_supabase_uid('astaff_other')),
  'admin makes office staff a teacher');
select throws_ok(
  format($$ select public.ask_mu_admin_update_profile(%L, p_office => repeat('x', 201)) $$, tests.get_supabase_uid('astaff')),
  'ask_mu_invalid_input', 'an office name over 200 characters is refused');
set local role postgres;
select is(
  (select array_agg(coalesce(office, '-') order by email collate "C") from public.ask_mu_profiles p
   join public.accounts a on a.id = p.account_id
   where a.email in ('astaff@test.com', 'ateacher_eee@test.com', 'astaff_other@test.com')),
  array['Admission Office', '-', 'Library'], 'office follows the staff role');
select is(
  (select new_value ->> 'office' from public.audit_log
   where action = 'profile.admin_update' and entity_id = tests.get_supabase_uid('astaff')::text),
  'Admission Office', 'an office change is audited');

-- ---- Suspension bites on the next call (FR-ACC-08) ----------------------------------
select tests.authenticate_as('aadmin');
select lives_ok(
  format($$ select public.ask_mu_admin_update_profile(%L, null, 'suspended') $$, tests.get_supabase_uid('astaff')),
  'admin suspends office staff');
select tests.authenticate_as('astaff');
select throws_ok($$ select public.ask_mu_review_content('a-fees') $$, 'ask_mu_not_allowed', 'a suspended person reviews nothing');

-- ---- Handover when a reviewer deletes their account --------------------------------
-- Every profile here has the same created_at, so the oldest-admin order is not tested
set local role postgres;
select lives_ok(
  $$ delete from auth.users where email = 'aadmin@test.com' $$,
  'an admin who approved rows can delete their account');
select is(
  (select owner from public.content where key = 'a-fees'), tests.get_supabase_uid('aadmin2'),
  'their rows pass to the other approved admin');
select ok(
  (select last_reviewed_at is not null from public.content where key = 'a-fees'),
  'so the row stays public');
select is(
  (select new_value ->> 'owner' from public.audit_log where action = 'content.handover' and entity_id = 'a-fees'),
  tests.get_supabase_uid('aadmin2')::text, 'the handover is audited');

select tests.authenticate_as('aadmin2');
select lives_ok($$ select public.ask_mu_review_content('a-no-office') $$, 'the last admin approves a row');
set local role postgres;
delete from auth.users where email = 'aadmin2@test.com';
select is(
  (select row(last_reviewed_at, owner)::text from public.content where key in ('a-fees', 'a-no-office') group by 1),
  '(,)', 'with no admin left, the rows fall back to draft');
select is(
  (select count(*)::int from public.audit_log
   where action = 'content.handover' and new_value -> 'owner' = 'null'::jsonb),
  2, 'and the audit says so for each row');

-- ---- Stored data (NFR-PRV-02) ----------------------------------------------------
select tests.create_supabase_user('apicture', 'apicture@test.com', null,
  '{"name": "Pic", "avatar_url": "https://lh3.googleusercontent.com/a/x"}');
select is(
  (select picture_url from public.accounts where email = 'apicture@test.com'), null,
  'the Google picture link is not stored');

select * from finish();

ROLLBACK;
