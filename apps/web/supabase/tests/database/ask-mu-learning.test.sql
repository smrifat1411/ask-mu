BEGIN;

select no_plan();

-- Batch 19c: the question log, votes, reports that say why, and taught questions

create function pg_temp.vec (p_head text) returns extensions.vector language sql as $$
  select ('[' || p_head || ',' || repeat('0,', 382 - (length(p_head) - length(replace(p_head, ',', '')))) || '0]')::extensions.vector
$$;
grant execute on function pg_temp.vec (text) to anon, authenticated, service_role;

select tests.create_supabase_user('ladmin', 'ladmin@test.com');
select tests.create_supabase_user('lstaff', 'lstaff@test.com');
update public.ask_mu_profiles set role = 'admin', status = 'approved', onboarded_at = now()
  where account_id = tests.get_supabase_uid('ladmin');
update public.ask_mu_profiles set role = 'staff', status = 'approved', office = 'Library', onboarded_at = now()
  where account_id = tests.get_supabase_uid('lstaff');

insert into public.content (kind, key, topic, title_en, title_bn, body_en, body_bn, office, last_reviewed_at, owner) values
  ('service', 'l-hostel', 'one_stop', 'Hostel seats', 'হোস্টেল সিট', 'Ask the hall office.', 'হল অফিসে জানুন।', 'Library', now(), tests.get_supabase_uid('ladmin')),
  ('admission', 'l-fees', 'fees', 'Fees', 'ফি', 'Tk 25,000.', '২৫,০০০ টাকা।', 'Library', now(), tests.get_supabase_uid('ladmin'));
insert into public.content (kind, key, topic, title_en, title_bn, body_en, body_bn, office) values
  ('service', 'l-draft', 'library', 'Draft', 'খসড়া', 'Not yet.', 'এখনো না।', 'Library');

select tests.rls_enabled('public', 'chat_questions');
select tests.rls_enabled('public', 'chat_votes');
select tests.rls_enabled('public', 'taught_questions');

-- ---- The server writes the log and votes; nobody reads votes ---------------------------
set local role service_role;
insert into public.chat_questions (message, language, topic, outcome, content_key, created_at) values
  ('older than 90 days', 'english', 'fees', 'answered', 'l-fees', now() - interval '90 days 1 minute'),
  ('almost 90 days', 'banglish', null, 'unsure', null, now() - interval '90 days' + interval '1 minute'),
  ('hostel e seat ase?', 'banglish', 'one_stop', 'not_yet', null, now());
insert into public.chat_votes (helpful, content_key, created_at) values
  (true, 'l-fees', now() - interval '1 year 1 minute'),
  (false, 'l-fees', now());
select throws_ok(
  $$ insert into public.chat_questions (message, outcome) values ('x', 'small_talk') $$,
  '23514', null, 'small talk is not kept in the log');
select throws_ok($$ select * from public.chat_votes $$, '42501', null, 'the server cannot read votes');
select throws_ok($$ delete from public.chat_questions $$, '42501', null, 'the server cannot delete the log');
select throws_ok(
  $$ insert into public.taught_questions (question, content_key, embedding) values ('x', 'l-fees', pg_temp.vec('1')) $$,
  '42501', null, 'the server cannot teach directly');
select throws_ok(
  $$ insert into public.chat_reports (message, answer, content_key, reason) values ('x', 'y', 'l-fees', 'other') $$,
  '23514', null, 'a report says missed or wrong');
select throws_ok(
  $$ insert into public.chat_reports (message, answer, content_key, reason, note) values ('x', 'y', 'l-fees', 'wrong', repeat('a', 501)) $$,
  '23514', null, 'a note holds at most 500 characters');
insert into public.chat_reports (id, message, answer, content_key, reason, note) values
  ('00000000-0000-0000-0000-00000000d001', 'cse er fee koto pore?', 'Tk 25,000.', 'l-fees', 'missed', null),
  ('00000000-0000-0000-0000-00000000d002', 'transcript fee?', 'Tk 500.', 'l-fees', 'wrong', 'fee changed this term');
insert into public.chat_unanswered (id, message, reason) values
  ('00000000-0000-0000-0000-00000000e001', 'hostel e seat ase?', 'no_content'),
  ('00000000-0000-0000-0000-00000000e002', 'ajker weather kemon?', 'low_confidence');
reset role;

select is(
  (select count(*)::int from information_schema.columns
   where table_schema = 'public' and table_name in ('chat_questions', 'chat_votes')
     and column_name ~ 'user|account|session|address|ip|owner|email|role|department|batch|asker'),
  0, 'the log and votes have no column for a person or their group');
select is(
  (select status from public.chat_unanswered where id = '00000000-0000-0000-0000-00000000e001'),
  'open', 'a new unanswered question is open');

-- ---- Who reads what ----------------------------------------------------------------------
set local role anon;
select throws_ok($$ select * from public.chat_questions $$, '42501', null, 'a guest cannot read the log');
select throws_ok($$ select * from public.taught_questions $$, '42501', null, 'a guest cannot read taught questions');
select throws_ok($$ insert into public.chat_votes (helpful, content_key) values (true, 'l-fees') $$, '42501', null, 'a guest cannot vote directly');
select throws_ok(
  $$ select * from public.ask_mu_taught_match(pg_temp.vec('1'), 'x') $$,
  '42501', null, 'a guest cannot run the taught lookup');
reset role;

select tests.authenticate_as('lstaff');
select is((select count(*)::int from public.chat_questions), 0, 'staff cannot read the log');
select is((select count(*)::int from public.taught_questions), 0, 'staff cannot read taught questions');
select throws_ok(
  $$ select public.ask_mu_teach('log', (select min(id) from public.chat_questions)::text, 'l-fees', pg_temp.vec('1')) $$,
  'ask_mu_not_allowed', 'staff cannot teach');
select throws_ok(
  $$ select public.ask_mu_untaught('00000000-0000-0000-0000-000000000000') $$,
  'ask_mu_not_allowed', 'staff cannot remove a taught question');

select tests.authenticate_as('ladmin');
select is((select count(*)::int from public.chat_questions), 3, 'admin reads the log');
select throws_ok($$ select * from public.chat_votes $$, '42501', null, 'admin cannot read votes yet');
select throws_ok($$ select embedding from public.taught_questions $$, '42501', null, 'admin does not read the vectors');
select throws_ok($$ update public.chat_questions set message = 'x' $$, '42501', null, 'admin cannot change the log');
select throws_ok(
  $$ select * from public.ask_mu_taught_match(pg_temp.vec('1'), 'x') $$,
  '42501', null, 'the taught lookup is the chat server''s');

-- ---- Teach -------------------------------------------------------------------------------
select throws_ok(
  $$ select public.ask_mu_teach('unanswered', '00000000-0000-0000-0000-00000000e001', 'l-draft', pg_temp.vec('1')) $$,
  'ask_mu_invalid_input', 'a draft row cannot be taught');
select throws_ok(
  $$ select public.ask_mu_teach('unanswered', 'not-a-uuid', 'l-hostel', pg_temp.vec('1')) $$,
  'ask_mu_invalid_input', 'a bad id is refused');
select throws_ok(
  $$ select public.ask_mu_teach('unanswered', '00000000-0000-0000-0000-00000000e099', 'l-hostel', pg_temp.vec('1')) $$,
  'ask_mu_invalid_input', 'an unknown question is refused');
select throws_ok(
  $$ select public.ask_mu_teach('elsewhere', '00000000-0000-0000-0000-00000000e001', 'l-hostel', pg_temp.vec('1')) $$,
  'ask_mu_invalid_input', 'an unknown source is refused');

select lives_ok(
  $$ select public.ask_mu_teach('unanswered', '00000000-0000-0000-0000-00000000e001', 'l-hostel', pg_temp.vec('1')) $$,
  'admin teaches an unanswered question its row');
select lives_ok(
  $$ select public.ask_mu_teach('report', '00000000-0000-0000-0000-00000000d001', 'l-fees', pg_temp.vec('0,1')) $$,
  'admin teaches a not-helpful question its row');
select lives_ok(
  $$ select public.ask_mu_teach('log', (select id from public.chat_questions where message = 'almost 90 days')::text, 'l-fees', pg_temp.vec('0,0,1')) $$,
  'admin teaches a question from the log');

select is(
  (select row(status, assigned_topic)::text from public.chat_unanswered where id = '00000000-0000-0000-0000-00000000e001'),
  '(taught,one_stop)', 'the unanswered question leaves To do with its row''s topic as its label');
select is(
  (select status from public.chat_reports where id = '00000000-0000-0000-0000-00000000d001'),
  'fixed', 'the report leaves To do');
select is(
  (select array_agg(question order by question) from public.taught_questions),
  array['almost 90 days', 'cse er fee koto pore?', 'hostel e seat ase?'],
  'the stored question is taught, as it was saved');

set local role postgres;
select is(
  (select departments from public.taught_questions where question = 'cse er fee koto pore?'),
  array['Department of Computer Science & Engineering'],
  'the departments a taught question names are kept with it');
select is(
  (select taught_by from public.taught_questions where question = 'hostel e seat ase?'),
  tests.get_supabase_uid('ladmin'), 'who taught it is kept');
select is(
  (select count(*)::int from public.audit_log where action = 'question.teach'),
  3, 'teaching is audited');
select is(
  (select count(*)::int from public.audit_log
   where action like 'question.%' and (new_value::text like '%seat%' or new_value::text like '%koto%')),
  0, 'the audit never copies the question');
reset role;

-- ---- The chat's lookup -------------------------------------------------------------------
set local role service_role;
select is(
  (select row(content_key, question, round(score::numeric, 3))::text
   from public.ask_mu_taught_match(pg_temp.vec('1'), 'hostel e seat ase')),
  '(l-hostel,"hostel e seat ase?",1.000)', 'the closest taught question and its score');
select is(
  (select content_key from public.ask_mu_taught_match(pg_temp.vec('0,1'), 'eee er fee koto pore?')),
  null, 'a question naming another department never takes a row taught for CSE');
select is(
  (select content_key from public.ask_mu_taught_match(pg_temp.vec('0,1'), 'CSE fee koto?')),
  'l-fees', 'the same department takes it');
reset role;

-- ---- Undo, and "not a university question" -----------------------------------------------
select tests.authenticate_as('ladmin');
select lives_ok(
  $$ select public.ask_mu_untaught((select id from public.taught_questions where question = 'hostel e seat ase?')) $$,
  'admin removes a taught question');
select lives_ok(
  $$ select public.ask_mu_untaught((select id from public.taught_questions where question = 'cse er fee koto pore?')) $$,
  'and another');
select throws_ok(
  $$ select public.ask_mu_untaught('00000000-0000-0000-0000-000000000000') $$,
  'ask_mu_invalid_input', 'an unknown taught question is refused');
select is(
  (select row(status, assigned_topic)::text from public.chat_unanswered where id = '00000000-0000-0000-0000-00000000e001'),
  '(open,)', 'its question is back in To do, with no label');
select is(
  (select status from public.chat_reports where id = '00000000-0000-0000-0000-00000000d001'),
  'open', 'its report is back in To do');
select lives_ok(
  $$ select public.ask_mu_dismiss_unanswered('00000000-0000-0000-0000-00000000e002') $$,
  'admin marks a question as not a university one');

set local role service_role;
select isnt(
  (select content_key from public.ask_mu_taught_match(pg_temp.vec('1'), 'hostel e seat ase')),
  'l-hostel', 'a removed question is searched as before');
reset role;

set local role postgres;
select is(
  (select count(*)::int from public.audit_log where action in ('question.untaught', 'unanswered.dismiss')),
  3, 'undo and dismiss are audited');

-- A row that goes takes its taught questions with it
delete from public.content where key = 'l-fees';
select is((select count(*)::int from public.taught_questions), 0, 'taught questions go with their row');

-- ---- Purge: the log at 90 days, votes at a year -----------------------------------------
reset role;
set local role ask_mu_collector;
select ok(public.ask_mu_purge_chat_logs() >= 2, 'the purge removes the old log and votes');
reset role;
select is(
  (select array_agg(message order by created_at) from public.chat_questions),
  array['almost 90 days', 'hostel e seat ase?'],
  'a logged question goes once it is older than 90 days, and not before');
select is((select count(*)::int from public.chat_votes), 1, 'a vote goes after a year');

select * from finish();

ROLLBACK;
