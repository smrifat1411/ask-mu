BEGIN;

select no_plan();

select tests.create_supabase_user('admin', 'admin@test.com');
select tests.create_supabase_user('rep58', 'rep58@test.com');
select tests.create_supabase_user('rep59', 'rep59@test.com');
select tests.create_supabase_user('teacher_cse', 'tcse@test.com');
select tests.create_supabase_user('teacher_eee', 'teee@test.com');
select tests.create_supabase_user('staff', 'staff@test.com');
select tests.create_supabase_user('stu', 'stu@test.com');
select tests.create_supabase_user('squatter', 'squatter@test.com');
select tests.create_supabase_user('joining_teacher', 'jt@test.com');

-- Fixtures, written directly as the database owner
update public.ask_mu_profiles set role = 'admin', status = 'approved', onboarded_at = now()
  where account_id = tests.get_supabase_uid('admin');
update public.ask_mu_profiles set role = 'class_rep', status = 'approved', department = 'cse', batch = '58', onboarded_at = now()
  where account_id = tests.get_supabase_uid('rep58');
update public.ask_mu_profiles set role = 'class_rep', status = 'approved', department = 'cse', batch = '59', onboarded_at = now()
  where account_id = tests.get_supabase_uid('rep59');
update public.ask_mu_profiles set role = 'teacher', status = 'approved', department = 'cse', onboarded_at = now()
  where account_id = tests.get_supabase_uid('teacher_cse');
update public.ask_mu_profiles set role = 'teacher', status = 'approved', department = 'eee', onboarded_at = now()
  where account_id = tests.get_supabase_uid('teacher_eee');
update public.ask_mu_profiles set role = 'staff', status = 'approved', department = 'cse', onboarded_at = now()
  where account_id = tests.get_supabase_uid('staff');

-- ---- Guests reach exactly the three public tables, nothing more -------------
-- Per column as well as per table: content is read through a column grant
select is(
  (select array_agg(c.relname::text order by c.relname) from pg_class c join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public' and c.relkind in ('r', 'v', 'm', 'p')
     and (has_any_column_privilege('anon', c.oid, 'select, insert, update, references')
       or has_table_privilege('anon', c.oid, 'delete, truncate'))),
  array['content', 'notice_sources', 'notices'],
  'anon can reach only the public tables');

select is(
  (select array_agg(privilege_type::text order by privilege_type) from information_schema.role_column_grants
   where grantee = 'anon' and table_schema = 'public' and table_name = 'content' and column_name = 'title_en'),
  array['SELECT'],
  'anon can read content and do nothing else to it');

select is(
  (select array_agg(p.proname::text order by p.proname) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and has_function_privilege('anon', p.oid, 'execute')),
  array['ask_mu_notice_sources', 'ask_mu_sources_behind'],
  'anon can execute only the public source functions');

-- ---- A user cannot change their own role or status -------------------------
select tests.authenticate_as('stu');

select throws_ok(
  $$ update public.ask_mu_profiles set role = 'admin', status = 'approved' where account_id = auth.uid() $$,
  '42501', null, 'a user cannot write their own profile directly');

select throws_ok(
  $$ select public.ask_mu_submit_onboarding('admin', 'cse', '222-115-001', '58', p_consent => true) $$,
  'ask_mu_invalid_input', 'admin cannot be claimed at onboarding');

select throws_ok(
  $$ select public.ask_mu_submit_onboarding('class_rep', 'cse', '222-115-001', '58', p_consent => true) $$,
  'ask_mu_invalid_input', 'class_rep cannot be claimed at onboarding');

-- ---- Onboarding validation -------------------------------------------------
select throws_ok(
  $$ select public.ask_mu_submit_onboarding('student', 'cse', 'x', '58', p_consent => true) $$,
  'ask_mu_invalid_input', 'a malformed Student ID is refused');

select throws_ok(
  $$ select public.ask_mu_submit_onboarding('student', 'cse', '222-115-001', '58th', p_consent => true) $$,
  'ask_mu_invalid_input', 'a malformed batch is refused');

select throws_ok(
  $$ select public.ask_mu_submit_onboarding('student', null, '222-115-001', '58', p_consent => true) $$,
  'ask_mu_invalid_input', 'a student needs a department');

select throws_ok(
  $$ select public.ask_mu_submit_onboarding('student', 'cse', ' 222-115-abc ', ' 58 ') $$,
  'ask_mu_consent_required', 'onboarding without consent is refused (NFR-PRV-01)');

select lives_ok(
  $$ select public.ask_mu_submit_onboarding('student', 'cse', ' 222-115-abc ', ' 58 ', p_consent => true) $$,
  'a student can submit onboarding');

select row_eq(
  $$ select role, status, student_id, batch from public.ask_mu_profiles where account_id = auth.uid() $$,
  row ('student'::public.ask_mu_role, 'pending'::public.ask_mu_profile_status, '222-115-ABC'::text, '58'::text),
  'onboarding leaves the student pending, with a normalised ID and batch');

select ok(
  (select consented_at is not null from public.ask_mu_profiles where account_id = auth.uid()),
  'onboarding records when consent was given');

select throws_ok(
  $$ select public.ask_mu_submit_onboarding('student', 'eee', '222-115-ABC', '10', p_consent => true) $$,
  'ask_mu_already_submitted', 'details cannot change while a review is open');

-- ---- Pending means guest access only (FR-ACC-06) ---------------------------
select is(public.ask_mu_my_role(), null, 'a pending user has no role');
select is(public.ask_mu_is_staff(), false, 'a pending user is not staff');
select is((select count(*) from public.ask_mu_pending_reviews()), 0::bigint, 'a pending user sees no queue');

select throws_ok(
  $$ select public.ask_mu_review_profile(auth.uid(), true) $$,
  'ask_mu_not_allowed', 'a user cannot approve themselves');

select throws_ok(
  format($$ select public.ask_mu_review_profile(%L, true) $$, tests.get_supabase_uid('joining_teacher')),
  'ask_mu_not_allowed', 'a pending user cannot approve anyone');

select throws_ok(
  format($$ select public.ask_mu_admin_update_profile(%L, 'admin', 'approved') $$, tests.get_supabase_uid('squatter')),
  'ask_mu_not_allowed', 'a pending user cannot make another account admin');

select is(
  (select count(*) from public.ask_mu_profiles), 1::bigint,
  'a student can read only their own profile');

-- Guests still read notices
set local role anon;
select lives_ok($$ select count(*) from public.notices $$, 'guests can read notices');
select lives_ok($$ select count(*) from public.content $$, 'guests can read content');
select throws_ok($$ select * from public.sources $$, '42501', null, 'guests cannot read sources');
select throws_ok($$ select * from public.audit_log $$, '42501', null, 'guests cannot read the audit log');
select throws_ok($$ select public.ask_mu_pending_reviews() $$, '42501', null, 'guests cannot call the review queue');
select throws_ok($$ select * from public.ask_mu_profiles $$, '42501', null, 'guests cannot read profiles');

-- ---- Who may review whom (FR-ACC-04) ---------------------------------------
select tests.authenticate_as('rep59');
select is((select count(*) from public.ask_mu_pending_reviews() where email = 'stu@test.com'), 0::bigint, 'a Class Rep does not see another batch');
select throws_ok(
  format($$ select public.ask_mu_review_profile(%L, true) $$, tests.get_supabase_uid('stu')),
  'ask_mu_not_allowed', 'a Class Rep cannot approve another batch');

select tests.authenticate_as('teacher_eee');
select throws_ok(
  format($$ select public.ask_mu_review_profile(%L, true) $$, tests.get_supabase_uid('stu')),
  'ask_mu_not_allowed', 'a teacher cannot approve another department');

select tests.authenticate_as('staff');
select throws_ok(
  format($$ select public.ask_mu_review_profile(%L, true) $$, tests.get_supabase_uid('stu')),
  'ask_mu_not_allowed', 'office staff cannot approve students');

select tests.authenticate_as('teacher_cse');
select is((select count(*) from public.ask_mu_pending_reviews() where email = 'stu@test.com'), 1::bigint, 'a teacher sees students of their department');
select is((select count(*) from public.ask_mu_profiles), 1::bigint, 'a teacher reads profiles only through the queue');

select tests.authenticate_as('rep58');
select is(
  (select email from public.ask_mu_pending_reviews() where student_id = '222-115-ABC'), 'stu@test.com',
  'a Class Rep sees their own batch, with name and email');

-- ---- One Student ID, one account (FR-ACC-05) -------------------------------
select tests.authenticate_as('squatter');
select lives_ok(
  $$ select public.ask_mu_submit_onboarding('student', 'cse', '222-115-abc', '58', p_consent => true) $$,
  'a pending claim does not lock an ID, so a squatter cannot block the real student');

select tests.authenticate_as('rep58');
select is(
  (select count(*) from public.ask_mu_pending_reviews() where duplicate_student_id), 2::bigint,
  'the reviewer is warned about both claims on one ID');
select lives_ok(
  format($$ select public.ask_mu_review_profile(%L, true) $$, tests.get_supabase_uid('stu')),
  'a Class Rep can approve their own batch');
select throws_ok(
  format($$ select public.ask_mu_review_profile(%L, true) $$, tests.get_supabase_uid('squatter')),
  'ask_mu_student_id_taken', 'a second account cannot be approved on the same ID');
select lives_ok(
  format($$ select public.ask_mu_review_profile(%L, false) $$, tests.get_supabase_uid('squatter')),
  'a Class Rep can reject');

select tests.authenticate_as('stu');
select is(public.ask_mu_my_role(), 'student'::public.ask_mu_role, 'an approved student has their role');
select throws_ok(
  $$ select public.ask_mu_submit_onboarding('teacher', 'cse', p_consent => true) $$,
  'ask_mu_already_submitted', 'an approved user cannot re-onboard into another role');

-- ---- A rejected user can try again -----------------------------------------
select tests.authenticate_as('squatter');
select throws_ok(
  $$ select public.ask_mu_submit_onboarding('student', 'cse', '222-115-ABC', '58', p_consent => true) $$,
  'ask_mu_student_id_taken', 'an approved ID cannot be claimed at onboarding');
select lives_ok(
  $$ select public.ask_mu_submit_onboarding('student', 'cse', '222-115-999', '58', p_consent => true) $$,
  'a rejected user can submit again');
select is(
  (select status from public.ask_mu_profiles where account_id = auth.uid()), 'pending'::public.ask_mu_profile_status,
  'resubmitting returns to pending');

-- ---- Non-students are admin only -------------------------------------------
select tests.authenticate_as('joining_teacher');
select lives_ok($$ select public.ask_mu_submit_onboarding('teacher', 'cse', p_consent => true) $$, 'a teacher can submit onboarding');
select is(public.ask_mu_is_staff(), false, 'a claimed teacher role gives no power until approved');

select tests.authenticate_as('teacher_cse');
select throws_ok(
  format($$ select public.ask_mu_review_profile(%L, true) $$, tests.get_supabase_uid('joining_teacher')),
  'ask_mu_not_allowed', 'a teacher cannot approve another teacher');

select tests.authenticate_as('admin');
select lives_ok(
  format($$ select public.ask_mu_review_profile(%L, true) $$, tests.get_supabase_uid('joining_teacher')),
  'admin approves teachers');

-- ---- Admin roles and suspension (FR-ACC-07, FR-ACC-08) ---------------------
select tests.authenticate_as('rep58');
select throws_ok(
  format($$ select public.ask_mu_admin_update_profile(%L, 'admin') $$, tests.get_supabase_uid('rep58')),
  'ask_mu_not_allowed', 'a non-admin cannot assign roles');

select tests.authenticate_as('admin');
select throws_ok(
  format($$ select public.ask_mu_admin_update_profile(%L, 'student') $$, tests.get_supabase_uid('admin')),
  'ask_mu_not_allowed', 'admin cannot change their own role, so the last admin cannot lock everyone out');
select throws_ok(
  format($$ select public.ask_mu_admin_update_profile(%L, null, 'rejected') $$, tests.get_supabase_uid('stu')),
  'ask_mu_invalid_input', 'admin can only approve or suspend');
select lives_ok(
  format($$ select public.ask_mu_admin_update_profile(%L, 'driver') $$, tests.get_supabase_uid('staff')),
  'admin can assign a role');
select lives_ok(
  format($$ select public.ask_mu_admin_update_profile(%L, null, 'suspended') $$, tests.get_supabase_uid('teacher_cse')),
  'admin can suspend');

select tests.authenticate_as('teacher_cse');
select is(public.ask_mu_my_role(), null, 'a suspended user loses their role at the next request');
select is(public.ask_mu_is_staff(), false, 'a suspended teacher is no longer staff');
select is((select count(*) from public.ask_mu_pending_reviews()), 0::bigint, 'a suspended reviewer loses the queue');
select throws_ok(
  format($$ select public.ask_mu_admin_update_profile(%L, 'admin', 'approved') $$, tests.get_supabase_uid('teacher_cse')),
  'ask_mu_not_allowed', 'a suspended user cannot use admin functions');
select throws_ok(
  format($$ select public.ask_mu_admin_update_profile(%L, 'admin', 'approved') $$, tests.get_supabase_uid('stu')),
  'ask_mu_not_allowed', 'a suspended user cannot promote someone else');

select tests.authenticate_as('admin');
select is(
  (select count(*) from public.audit_log where actor in (tests.get_supabase_uid('rep58'), tests.get_supabase_uid('admin'))), 5::bigint,
  'every review and admin change is in the audit log');

-- ---- Account deletion is not blocked by history (FR-ACC-09) ----------------
set local role postgres;
select lives_ok(
  format($$ delete from auth.users where id = %L $$, tests.get_supabase_uid('rep58')),
  'a user who approved someone can still delete their account');
select is(
  (select approved_by from public.ask_mu_profiles where account_id = tests.get_supabase_uid('stu')), null,
  'the approved student stays, without the link to the deleted reviewer');

select * from finish();
ROLLBACK;
