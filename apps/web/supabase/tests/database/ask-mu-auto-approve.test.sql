BEGIN;

select no_plan();

select tests.create_supabase_user('zadmin', 'zadmin@test.com');
select tests.create_supabase_user('zadmin2', 'zadmin2@test.com');
select tests.create_supabase_user('zstaff', 'zstaff@test.com');
select tests.create_supabase_user('zstu', 'zstu@test.com');

update public.ask_mu_profiles set role = 'admin', status = 'approved', onboarded_at = now()
  where account_id in (tests.get_supabase_uid('zadmin'), tests.get_supabase_uid('zadmin2'));
update public.ask_mu_profiles set role = 'staff', status = 'approved', office = 'Library', onboarded_at = now()
  where account_id = tests.get_supabase_uid('zstaff');
update public.ask_mu_profiles set role = 'student', status = 'approved', department = 'cse', batch = '58',
  student_id = '222-115-778', onboarded_at = now()
  where account_id = tests.get_supabase_uid('zstu');

-- A draft that waits from before the rule is turned on
insert into public.content (kind, key, title_en, title_bn, body_en, body_bn, office, source_url) values
  ('service', 'z-waiting', 'Waiting', 'অপেক্ষা', 'Old draft.', 'পুরনো খসড়া।', 'Library', 'https://metrouni.edu.bd/w');

-- ---- The setting: one row, off, no direct access ----------------------------------
select is((select count(*)::int from public.app_settings), 1, 'one settings row');
select is((select auto_approve_by from public.app_settings), null, 'off by default');
select ok(not has_table_privilege('authenticated', 'public.app_settings', 'select'), 'people cannot read the settings table');
select ok(not has_table_privilege('ask_mu_collector', 'public.app_settings', 'update'), 'the loader cannot turn the rule on');
select throws_ok($$ insert into public.app_settings (id) values (false) $$, '23514', null, 'no second row');

-- ---- Only an admin turns it on --------------------------------------------------
select tests.authenticate_as('zstaff');
select throws_ok($$ select public.ask_mu_set_auto_approve(true) $$, 'ask_mu_not_allowed', 'office staff cannot turn it on');
select tests.authenticate_as('zstu');
select throws_ok($$ select public.ask_mu_set_auto_approve(true) $$, 'ask_mu_not_allowed', 'a student cannot turn it on');
select is((select count(*)::int from public.ask_mu_auto_approve_state()), 0, 'a student cannot read the state');

select tests.authenticate_as('zadmin');
select throws_ok($$ select public.ask_mu_set_auto_approve(null) $$, 'ask_mu_invalid_input', 'on or off, nothing else');
select lives_ok($$ select public.ask_mu_set_auto_approve(true) $$, 'an admin turns it on');
select lives_ok($$ select public.ask_mu_set_auto_approve(true) $$, 'turning it on again is harmless');
select is(
  (select row(is_on, by_name is not null, since is not null)::text from public.ask_mu_auto_approve_state()),
  '(t,t,t)', 'the state says on, by whom and since when');

select tests.authenticate_as('zstaff');
select is((select is_on from public.ask_mu_auto_approve_state()), true, 'office staff see it is on, for Review');

set local role postgres;
select is((select auto_approve_by from public.app_settings), tests.get_supabase_uid('zadmin'), 'the admin who turned it on is kept');
select is(
  (select count(*)::int from public.audit_log where action = 'settings.auto_approve' and actor = tests.get_supabase_uid('zadmin')),
  1, 'turning it on is one audit entry, the repeat none');

-- ---- The loader's new rows are approved, under that admin ---------------------------
select tests.clear_authentication();
set local role ask_mu_collector;
insert into public.content (kind, key, title_en, title_bn, body_en, body_bn, office, source_url) values
  ('service', 'z-new', 'New', 'নতুন', 'Fresh text.', 'নতুন লেখা।', 'Library', 'https://metrouni.edu.bd/n');
-- A Bangla title with no Bangla body (one whole language is enough since Batch 19b)
insert into public.content (kind, key, title_en, title_bn, body_en, source_url) values
  ('service', 'z-half', 'Half', 'অর্ধেক', 'English only.', 'https://metrouni.edu.bd/h');
reset role;

select is(
  (select row(last_reviewed_at is not null, owner, auto_approved, needs_review)::text from public.content where key = 'z-new'),
  row(true, tests.get_supabase_uid('zadmin'), true, false)::text,
  'a new row from the loader is approved automatically, owned by the admin');
select is(
  (select count(*)::int from public.audit_log where action = 'content.auto_approve' and entity_id = 'z-new' and actor is null),
  1, 'each automatic approval is an audit entry');
select is((select last_reviewed_at from public.content where key = 'z-half'), null, 'a row with half a language stays a draft');

-- Drafts that already waited stay drafts: filling a vector is no new text
select tests.clear_authentication();
set local role ask_mu_collector;
update public.content set embedding_en = ('[1,' || repeat('0,', 382) || '0]')::extensions.vector where key = 'z-waiting';
reset role;
select is((select last_reviewed_at from public.content where key = 'z-waiting'), null, 'a draft from before stays on Review');

-- Changed text is a new draft, approved again by the rule
select tests.clear_authentication();
set local role ask_mu_collector;
update public.content set body_en = 'Changed text.' where key = 'z-new';
reset role;
select is(
  (select row(last_reviewed_at is not null, auto_approved)::text from public.content where key = 'z-new'),
  '(t,t)', 'changed text from the loader is approved again');
select is(
  (select count(*)::int from public.audit_log where entity_id = 'z-new' and action in ('content.change', 'content.auto_approve')),
  3, 'the change and both approvals are audited');

-- The loader still cannot approve by itself
select tests.clear_authentication();
set local role ask_mu_collector;
select throws_ok($$ update public.content set auto_approved = true where key = 'z-waiting' $$, '42501', null,
  'the loader cannot set the mark');
select throws_ok($$ update public.content set last_reviewed_at = now() where key = 'z-waiting' $$, '42501', null,
  'the loader still cannot approve');
reset role;

-- ---- People: an edit waits for a person, a review clears the mark -------------------
select tests.authenticate_as('zstaff');
select lives_ok(
  $$ select public.ask_mu_edit_content('z-new', 'New', 'নতুন', 'Edited by a person.', 'মানুষের এডিট।') $$,
  'staff edit a row approved automatically');
set local role postgres;
select is(
  (select row(last_reviewed_at, auto_approved)::text from public.content where key = 'z-new'),
  '(,f)', 'a person''s edit is a draft for a person to approve, rule or not');

select tests.clear_authentication();
set local role ask_mu_collector;
insert into public.content (kind, key, title_en, title_bn, body_en, body_bn, office, source_url) values
  ('service', 'z-read', 'Read', 'পড়া', 'To read.', 'পড়ার জন্য।', 'Library', 'https://metrouni.edu.bd/r');
reset role;
select tests.authenticate_as('zstaff');
select is((select approved_count from public.ask_mu_auto_approve_state()), 1::bigint, 'the state counts rows no person has read');
select lives_ok($$ select public.ask_mu_review_content('z-read') $$, 'staff approve a row the rule approved');
set local role postgres;
select is(
  (select row(owner, auto_approved)::text from public.content where key = 'z-read'),
  row(tests.get_supabase_uid('zstaff'), false)::text, 'a person''s review clears the mark and takes the row');

select tests.clear_authentication();
set local role ask_mu_collector;
insert into public.content (kind, key, title_en, title_bn, body_en, body_bn, office, source_url) values
  ('service', 'z-reject', 'Reject', 'বাতিল', 'To reject.', 'বাতিলের জন্য।', 'Library', 'https://metrouni.edu.bd/x');
reset role;
select tests.authenticate_as('zstaff');
select lives_ok($$ select public.ask_mu_reject_content('z-reject') $$, 'staff reject a row the rule approved');
set local role postgres;
select is(
  (select row(last_reviewed_at, auto_approved, rejected_at is not null)::text from public.content where key = 'z-reject'),
  '(,f,t)', 'rejecting takes it off the public and drops the mark');

-- ---- Off again ---------------------------------------------------------------------
select tests.authenticate_as('zadmin2');
select lives_ok($$ select public.ask_mu_set_auto_approve(false) $$, 'another admin turns it off');
select is(
  (select row(is_on, by_name, since)::text from public.ask_mu_auto_approve_state()), '(f,,)', 'the state says off');

select tests.clear_authentication();
set local role ask_mu_collector;
insert into public.content (kind, key, title_en, title_bn, body_en, body_bn, source_url) values
  ('service', 'z-off', 'Off', 'বন্ধ', 'Off.', 'বন্ধ।', 'https://metrouni.edu.bd/o');
reset role;
select is((select last_reviewed_at from public.content where key = 'z-off'), null, 'with it off, new rows are drafts');
select is(
  (select count(*)::int from public.audit_log where action = 'settings.auto_approve'), 2, 'turning it off is audited too');

-- ---- Deleting the admin who turned it on turns it off --------------------------------
select tests.authenticate_as('zadmin');
select lives_ok($$ select public.ask_mu_set_auto_approve(true) $$, 'on again');
set local role postgres;
delete from auth.users where id = (select tests.get_supabase_uid('zadmin'));
select is((select auto_approve_by from public.app_settings), null, 'the rule ends with the account of the admin who set it');

select * from finish();

ROLLBACK;
