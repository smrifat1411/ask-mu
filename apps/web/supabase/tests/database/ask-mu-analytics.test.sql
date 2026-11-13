BEGIN;

select no_plan();

-- The seed's accounts leave (rolled back at the end), so every count here is this file's.
-- Three accounts first: an admin, a law teacher and a pending student
delete from public.ask_mu_profiles;
select tests.create_supabase_user('zadmin', 'zadmin@test.com');
select tests.create_supabase_user('zlaw', 'zlaw@test.com');
select tests.create_supabase_user('zpend', 'zpend@test.com');

update public.ask_mu_profiles set role = 'admin', status = 'approved', onboarded_at = now()
  where account_id = tests.get_supabase_uid('zadmin');
update public.ask_mu_profiles set role = 'teacher', status = 'approved', department = 'law', onboarded_at = now()
  where account_id = tests.get_supabase_uid('zlaw');
update public.ask_mu_profiles set department = 'cse', batch = '60', student_id = '242-115-001', onboarded_at = now()
  where account_id = tests.get_supabase_uid('zpend');

insert into public.content (kind, key, title_en, title_bn, body_en, body_bn, source_url) values
  ('admission', 'z-fees', 'Fees', 'ফি', 'Fees text.', 'ফির লেখা।', 'https://metrouni.edu.bd/f');

-- ---- No direct access to events or salts ------------------------------------------
select ok(not has_table_privilege('authenticated', 'public.chat_events', 'select'), 'people cannot read events');
select ok(not has_table_privilege('service_role', 'public.chat_events', 'select'), 'the web server cannot read events');
select ok(not has_table_privilege('service_role', 'public.chat_events', 'insert'), 'the web server writes only through the logger');
select ok(not has_table_privilege('service_role', 'public.chat_event_salts', 'select'), 'nobody reads a salt');
select ok(not has_function_privilege('authenticated', 'public.ask_mu_log_chat_event(text, uuid, text, text, text, text, text, integer)', 'execute'),
  'a signed-in person cannot write an event');
select ok(not has_function_privilege('anon', 'public.ask_mu_log_chat_event(text, uuid, text, text, text, text, text, integer)', 'execute'),
  'a guest cannot write an event');
select ok(has_function_privilege('service_role', 'public.ask_mu_log_chat_event(text, uuid, text, text, text, text, text, integer)', 'execute'),
  'the web server can');
select ok(not has_function_privilege('anon', 'public.ask_mu_analytics(integer)', 'execute'), 'a guest cannot read analytics');

-- ---- The logger ---------------------------------------------------------------------
-- A salt left from yesterday goes with the first event of today
insert into public.chat_event_salts (day, salt) values ((now() at time zone 'Asia/Dhaka')::date - 1, 'old');

set local role service_role;
select public.ask_mu_log_chat_event('user:' || tests.get_supabase_uid('zlaw'), tests.get_supabase_uid('zlaw'),
  'app', 'english', 'fees', 'answered', 'z-fees', 900);
select public.ask_mu_log_chat_event('user:' || tests.get_supabase_uid('zpend'), tests.get_supabase_uid('zpend'),
  'widget', 'banglish', 'routine_today', 'not_yet', null, 700);
select public.ask_mu_log_chat_event('address:10.0.0.1', null, 'app', 'bangla', 'fees', 'answered', 'z-fees', 1100);
select public.ask_mu_log_chat_event('address:10.0.0.1', null, 'app', 'bangla', 'greeting', 'small_talk', null, 300);
select public.ask_mu_log_chat_event('user:' || tests.get_supabase_uid('zadmin'), tests.get_supabase_uid('zadmin'),
  'app', 'english', 'fees', 'answered', 'z-fees', -5);
reset role;

select is((select count(*)::int from public.chat_event_salts), 1, 'one salt: yesterday''s is deleted');
select is((select day from public.chat_event_salts), (now() at time zone 'Asia/Dhaka')::date, 'and it is today''s');
select is(
  (select count(*)::int from public.chat_events
    where asker like '%' || tests.get_supabase_uid('zlaw')::text || '%' or asker like '%10.0.0.1%'),
  0, 'no account id or address is stored');
select is(
  (select row(signed_in, role, department, batch)::text from public.chat_events where topic = 'fees' and channel = 'app' and language = 'english' and ms = 900),
  '(t,teacher,law,)', 'an approved account keeps its role and department, never the account');
select is(
  (select row(signed_in, role, department, batch)::text from public.chat_events where channel = 'widget'),
  '(t,,,)', 'an account not yet approved keeps no role, department or batch');
select is(
  (select count(distinct asker)::int from public.chat_events where not signed_in), 1,
  'one guest is one asker for the day');
select is((select count(distinct asker)::int from public.chat_events), 4, 'four senders, four askers');
select is((select ms from public.chat_events where role = 'admin'), 0, 'a negative time is stored as 0');

-- ---- Who may read analytics -------------------------------------------------------------
select tests.authenticate_as('zlaw');
select throws_ok($$ select public.ask_mu_analytics(30) $$, '42501', null, 'a teacher cannot read analytics');
select tests.authenticate_as('zadmin');
select throws_ok($$ select public.ask_mu_analytics(14) $$, '22023', null, 'only 7, 30 or 90 days');

-- ---- Fewer than 5 accounts: no split and no groups ----------------------------------------
select is((select (public.ask_mu_analytics(30) ->> 'accounts')::int), 3, 'three accounts');
select is((select public.ask_mu_analytics(30) -> 'audience'), 'null'::jsonb, 'no guest and signed-in split under 5 accounts');
select is((select public.ask_mu_analytics(30) -> 'groups'), '[]'::jsonb, 'and no groups');
select is((select public.ask_mu_analytics(30) -> 'before'), 'null'::jsonb, 'nothing before the range: no comparison');

-- ---- Groups: 8 CSE 58 students and 3 BBA 52 students join ---------------------------------
select tests.authenticate_as('zadmin');
reset role;
select tests.create_supabase_user('zs' || i, 'zs' || i || '@test.com') from generate_series(1, 8) i;
select tests.create_supabase_user('zb' || i, 'zb' || i || '@test.com') from generate_series(1, 3) i;
update public.ask_mu_profiles set role = 'student', status = 'approved', department = 'cse', batch = '58', onboarded_at = now()
  where account_id in (select tests.get_supabase_uid('zs' || i) from generate_series(1, 8) i);
update public.ask_mu_profiles set role = 'student', status = 'approved', department = 'bba', batch = '52', onboarded_at = now()
  where account_id in (select tests.get_supabase_uid('zb' || i) from generate_series(1, 3) i);

set local role service_role;
select public.ask_mu_log_chat_event('user:' || tests.get_supabase_uid('zs' || i), tests.get_supabase_uid('zs' || i),
  'app', 'english', 'fees', 'answered', 'z-fees', 1000) from generate_series(1, 8) i;
select public.ask_mu_log_chat_event('user:' || tests.get_supabase_uid('zb' || i), tests.get_supabase_uid('zb' || i),
  'app', 'banglish', 'eligibility', 'unsure', null, 1500) from generate_series(1, 3) i;
reset role;

select tests.authenticate_as('zadmin');
create temporary table a as select public.ask_mu_analytics(30) as j;
grant select on a to authenticated;

select is((select (j ->> 'accounts')::int from a), 14, 'fourteen accounts');
select is((select j -> 'now' ->> 'questions' from a)::int, 16, 'every reply is a question');
select is((select j -> 'now' ->> 'answered' from a)::int, 11, 'answered');
select is((select j -> 'now' ->> 'asked' from a)::int, 15, 'questions about the university leave out small talk');
select is((select j -> 'now' ->> 'people' from a)::int, 15, 'people: one guest and fourteen accounts');
select ok((select j -> 'now' ->> 'median_ms' from a) is not null, 'a median time');
select is((select j -> 'audience' -> 'guest' from a), '{"people": 1, "questions": 2}'::jsonb, 'guests');
select is((select j -> 'audience' -> 'signed_in' from a), '{"people": 14, "questions": 14}'::jsonb, 'signed in');
select is((select j -> 'misses' -> 0 from a), '{"topic": "eligibility", "unsure": 3, "not_yet": 0}'::jsonb, 'the topic missed most first');
select is((select j -> 'rows' -> 0 from a), '{"key": "z-fees", "answers": 11, "title_bn": "ফি", "title_en": "Fees"}'::jsonb, 'the row that answered most');
select is((select jsonb_array_length(j -> 'days') from a), 30, 'one entry per day of the range');
select is((select j -> 'days' -> 29 from a) - 'day', '{"answered": 11, "missed": 4, "other": 1}'::jsonb, 'today, by outcome');

-- Department: law (1 account), none (admin and the pending student, 2), bba (3) are each
-- under 5 and fold together (6 accounts); cse (8) shows on its own
select is(
  (select jsonb_agg(g - 'dimension' - 'asked') from a, jsonb_array_elements(j -> 'groups') g where g ->> 'dimension' = 'department'),
  '[{"key": "cse", "answered": 8, "questions": 8}, {"key": "smaller", "answered": 2, "questions": 6}]'::jsonb,
  'groups under 5 fold into smaller, a group of 8 shows');

-- Batch: bba 52 (3) is under 5, and cse 58 (8) folds in too, or bba 52 could be worked out
-- as signed in minus cse 58
select is(
  (select jsonb_agg(g ->> 'key') from a, jsonb_array_elements(j -> 'groups') g where g ->> 'dimension' = 'batch'),
  '["smaller"]'::jsonb, 'a hidden group cannot be worked out by subtracting');

-- Role: admin, teacher and pending are 1 each, so the 11 students fold in with them
select is(
  (select jsonb_agg(g ->> 'key') from a, jsonb_array_elements(j -> 'groups') g where g ->> 'dimension' = 'role'),
  '["smaller"]'::jsonb, 'roles fold until the hidden ones cover 5');
select is(
  (select count(*)::int from a, jsonb_array_elements(j -> 'groups') g where g ->> 'key' in ('admin', 'teacher', 'law', 'unapproved', 'bba 52')),
  0, 'no group under 5 is ever returned');

-- ---- The range and the one before ----------------------------------------------------------
reset role;
insert into public.chat_events (created_at, channel, asker, signed_in, outcome, ms) values
  (now() - interval '40 days', 'app', 'x', false, 'answered', 500),
  (now() - interval '400 days', 'app', 'y', false, 'answered', 500);

select tests.authenticate_as('zadmin');
select is((select public.ask_mu_analytics(30) -> 'before' ->> 'questions')::int, 1, 'the 30 days before count on their own');
select is((select public.ask_mu_analytics(30) -> 'now' ->> 'questions')::int, 16, 'and not in the range');
select is((select public.ask_mu_analytics(7) -> 'before' ->> 'questions')::int, 0, 'an empty week before is zero, not missing');

-- ---- The purge: events after a year, and yesterday's salt -------------------------------------
reset role;
insert into public.chat_event_salts (day, salt) values ((now() at time zone 'Asia/Dhaka')::date - 1, 'old');
set local role ask_mu_collector;
select is((select public.ask_mu_purge_chat_logs()), 1::bigint, 'the purge deletes the year-old event');
reset role;
select is((select count(*)::int from public.chat_events where asker = 'y'), 0, 'gone');
select is((select count(*)::int from public.chat_events where asker = 'x'), 1, 'a newer one stays');
select is((select count(*)::int from public.chat_event_salts), 1, 'yesterday''s salt goes, today''s stays');

-- ---- Audit filters --------------------------------------------------------------------------
insert into public.audit_log (actor, action, entity, entity_id, created_at) values
  (tests.get_supabase_uid('zadmin'), 'profile.admin_update', 'ask_mu_profiles', 'a', now()),
  (tests.get_supabase_uid('zadmin'), 'auth.set_password', 'auth', 'b', now()),
  (tests.get_supabase_uid('zlaw'), 'notice.verify', 'notices', 'c', now()),
  (null, 'content.auto_approve', 'content', 'd', now()),
  (tests.get_supabase_uid('zadmin'), 'settings.auto_approve', 'app_settings', 'e', now() - interval '10 days');

select tests.authenticate_as('zadmin');
select is(
  (select array_agg(entity_id order by entity_id) from public.ask_mu_audit_entries(p_area => 'accounts')),
  array['a', 'b'], 'accounts: profile and auth entries');
select is(
  (select array_agg(entity_id) from public.ask_mu_audit_entries(p_actor => 'system')),
  array['d'], 'system: entries with no actor');
select is(
  (select array_agg(entity_id order by entity_id) from public.ask_mu_audit_entries(p_actor => tests.get_supabase_uid('zadmin')::text)),
  array['a', 'b', 'e'], 'one person''s entries');
select is(
  (select array_agg(entity_id) from public.ask_mu_audit_entries(
    p_actor => tests.get_supabase_uid('zadmin')::text, p_to => (now() at time zone 'Asia/Dhaka')::date - 5)),
  array['e'], 'up to a date, in Dhaka time');
select is((select count(*)::int from public.ask_mu_audit_entries(p_area => 'nothing')), 0, 'an unknown area matches nothing');
select is((select count(*)::int from public.ask_mu_audit_entries(p_limit => 3)), 3, 'the page size holds');
select is((select max(total)::int from public.ask_mu_audit_entries(p_area => 'accounts', p_limit => 1)), 2, 'total counts every match, not only the page');
select ok(
  (select array_agg(email order by email) from public.ask_mu_audit_actors()) @> array['zadmin@test.com', 'zlaw@test.com'],
  'the who filter lists people in the log');

select tests.authenticate_as('zlaw');
select is((select count(*)::int from public.ask_mu_audit_entries()), 0, 'a teacher reads no audit entries');
select is((select count(*)::int from public.ask_mu_audit_actors()), 0, 'nor the list of people');

select * from finish();

ROLLBACK;
