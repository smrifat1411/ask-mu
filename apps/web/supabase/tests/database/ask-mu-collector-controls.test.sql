BEGIN;

select no_plan();

select tests.create_supabase_user('cadmin', 'cadmin@test.com');
select tests.create_supabase_user('cstaff', 'cstaff@test.com');

update public.ask_mu_profiles set role = 'admin', status = 'approved', onboarded_at = now()
  where account_id = tests.get_supabase_uid('cadmin');
update public.ask_mu_profiles set role = 'staff', status = 'approved', office = 'Library', onboarded_at = now()
  where account_id = tests.get_supabase_uid('cstaff');

create temp table ids as
  select (select id from public.sources where name = 'MU Website Notices') as web,
    (select id from public.sources where name = 'MU Page Check') as pages,
    (select id from public.sources where name = 'WhatsApp') as forwarded;
grant select on ids to authenticated;

-- ---- Seeded intervals, and what the collector may write ----------------------------
select is((select every_minutes from public.sources where name = 'MU Website Notices'), 15, 'the website runs every 15 minutes');
select is((select every_minutes from public.sources where name = 'MU Page Check'), 1440, 'the page check runs once a day');
select is((select every_minutes from public.sources where name = 'WhatsApp'), null, 'a forwarded source has no collector');
select throws_ok($$ update public.sources set every_minutes = 4 where name = 'MU Website Notices' $$,
  '23514', null, 'the database refuses less than 5 minutes');
select ok(has_column_privilege('ask_mu_collector', 'public.sources', 'run_started_at', 'update'), 'a collector marks a run started');
select ok(not has_column_privilege('ask_mu_collector', 'public.sources', 'every_minutes', 'update'), 'a collector cannot change how often');
select ok(not has_column_privilege('ask_mu_collector', 'public.sources', 'fetch_requested_at', 'update'), 'a collector cannot ask itself to fetch');
select ok(not has_column_privilege('ask_mu_collector', 'public.sources', 'is_active', 'update'), 'a collector cannot resume itself');
select ok(not has_function_privilege('authenticated', 'public.ask_mu_monitor_tick(boolean)', 'execute'), 'a person cannot pose as the monitor');

-- ---- Fetch now: admin only, once a minute, audited -----------------------------------
select tests.authenticate_as('cstaff');
select throws_ok($$ select public.ask_mu_request_fetch((select web from ids)) $$, 'ask_mu_not_allowed', 'office staff cannot fetch');
select throws_ok($$ select public.ask_mu_update_source((select web from ids), 'MU Website Notices', 'official', null, array['notice_board', 'exam_schedule', 'class_routine'], 5, 2, 10, true) $$, 'ask_mu_not_allowed', 'office staff cannot change a source');
select throws_ok($$ select public.ask_mu_request_test_alert() $$, 'ask_mu_not_allowed', 'office staff cannot send a test alert');
select is((select count(*)::int from public.ask_mu_alert_state()), 0, 'office staff cannot read the alert state');

select tests.authenticate_as('cadmin');
select throws_ok($$ select public.ask_mu_request_fetch((select forwarded from ids)) $$, 'ask_mu_invalid_input', 'a forwarded source has nothing to fetch');
select lives_ok($$ select public.ask_mu_request_fetch((select web from ids)) $$, 'an admin asks the website to fetch now');
select throws_ok($$ select public.ask_mu_request_fetch((select web from ids)) $$, 'ask_mu_too_soon', 'a second request within a minute is refused');
select lives_ok($$ select public.ask_mu_request_fetch((select pages from ids)) $$, 'the minute is per source');
select is(
  (select row(fetch_state, fetch_wait_seconds between 58 and 60)::text from public.ask_mu_source_health() where name = 'MU Website Notices'),
  '(asked,t)', 'health says asked, and how long until the next request');

-- ---- The collector's view of the same request ----------------------------------------
set local role postgres;
select is(
  (select count(*)::int from public.audit_log where action = 'source.fetch' and actor = tests.get_supabase_uid('cadmin')),
  2, 'each request is an audit entry, the refused one none');
update public.sources set run_started_at = now() where name = 'MU Website Notices';
select tests.authenticate_as('cadmin');
select is((select fetch_state from public.ask_mu_source_health() where name = 'MU Website Notices'), 'running',
  'once the run starts, health says running');
set local role postgres;
update public.sources set last_success_at = now() + interval '1 second' where name = 'MU Website Notices';
select tests.authenticate_as('cadmin');
select is((select fetch_state from public.ask_mu_source_health() where name = 'MU Website Notices'), null,
  'after a success, nothing is pending');
set local role postgres;
update public.sources set run_started_at = now() - interval '61 minutes', last_success_at = now() - interval '2 hours', fetch_requested_at = null
  where name = 'MU Page Check';
select tests.authenticate_as('cadmin');
select is((select fetch_state from public.ask_mu_source_health() where name = 'MU Page Check'), null,
  'a run cut off over an hour ago is no longer shown as running');
select is((select array_agg(name) from public.ask_mu_source_health() where every_minutes is not null),
  array['MU Website Notices', 'MU Page Check'], 'the most frequent collector comes first');

-- ---- How often and paused --------------------------------------------------------------
select throws_ok($$ select public.ask_mu_update_source((select web from ids), 'MU Website Notices', 'official', null, array['notice_board', 'exam_schedule', 'class_routine'], 10, 2, 10, true) $$, 'ask_mu_invalid_input', '10 minutes is not a choice');
select throws_ok($$ select public.ask_mu_update_source((select pages from ids), 'MU Page Check', null, null, null, 60, 2, 10, true) $$, 'ask_mu_invalid_input', 'the page check keeps its day');
select throws_ok($$ select public.ask_mu_update_source((select web from ids), 'MU Website Notices', 'official', null, array['notice_board', 'exam_schedule', 'class_routine'], 15, 2, 10, null) $$, 'ask_mu_invalid_input', 'on or off, nothing else');
select lives_ok($$ select public.ask_mu_update_source((select web from ids), 'MU Website Notices', 'official', null, array['notice_board', 'exam_schedule', 'class_routine'], 15, 2, 10, true) $$, 'saving what is already set is harmless');
select lives_ok($$ select public.ask_mu_update_source((select web from ids), 'MU Website Notices', 'official', null, array['notice_board', 'exam_schedule', 'class_routine'], 5, 2, 10, false) $$, 'an admin sets 5 minutes and pauses');
select lives_ok($$ select public.ask_mu_update_source((select pages from ids), 'MU Page Check', null, null, null, 1440, 2, 10, false) $$, 'the page check can be paused');
select throws_ok($$ select public.ask_mu_request_fetch((select web from ids)) $$, 'ask_mu_invalid_input', 'a paused source does not fetch');
select is(
  (select row(every_minutes, is_active, behind, next_run_at is null, paused_by is not null, paused_at is not null)::text
   from public.ask_mu_source_health() where name = 'MU Website Notices'),
  '(5,f,f,t,t,t)', 'health shows the new interval, paused by whom, never behind, no next run');

set local role postgres;
select is(
  (select row(old_value, new_value)::text from public.audit_log where action = 'source.settings' and entity_id = 'MU Website Notices'),
  row('{"is_active": true, "every_minutes": 15}'::jsonb, '{"is_active": false, "every_minutes": 5}'::jsonb)::text,
  'the audit entry holds what changed; the unchanged save left none');

-- ---- Behind waits two intervals when that is longer than an hour -----------------------
update public.sources set every_minutes = 60, is_active = true, last_success_at = now() - interval '90 minutes'
  where name = 'MU Website Notices';
select is((select public.ask_mu_source_is_behind(s) from public.sources s where name = 'MU Website Notices'), false,
  'every hour: not behind after 90 minutes');
update public.sources set last_success_at = now() - interval '121 minutes' where name = 'MU Website Notices';
select is((select public.ask_mu_source_is_behind(s) from public.sources s where name = 'MU Website Notices'), true,
  'every hour: behind after two hours');

-- ---- Test alert: only when the monitor can send ----------------------------------------
select tests.authenticate_as('cadmin');
select throws_ok($$ select public.ask_mu_request_test_alert() $$, 'ask_mu_invalid_input', 'no test while alerts are not set up');

set local role ask_mu_collector;
select is((select test_waiting from public.ask_mu_monitor_tick(true)), false, 'the monitor reports it can send; no test waits');
reset role;

select tests.authenticate_as('cadmin');
select lives_ok($$ select public.ask_mu_request_test_alert() $$, 'an admin asks for a test alert');
select throws_ok($$ select public.ask_mu_request_test_alert() $$, 'ask_mu_too_soon', 'a second test within a minute is refused');
select is((select row(ready, test_state)::text from public.ask_mu_alert_state()), '(t,asked)', 'the page shows the test waiting');

set local role ask_mu_collector;
select is((select test_waiting from public.ask_mu_monitor_tick(true)), true, 'the monitor sees the test waiting');
select lives_ok($$ select public.ask_mu_test_alert_done(null) $$, 'the monitor reports it sent');
select is((select test_waiting from public.ask_mu_monitor_tick(true)), false, 'a sent test is not sent again');
reset role;

select tests.authenticate_as('cadmin');
select is((select row(test_state, test_sent_at is not null, test_error)::text from public.ask_mu_alert_state()), '(,t,)',
  'the page shows when it was sent');

set local role postgres;
select is((select count(*)::int from public.audit_log where action = 'source.test_alert'), 1, 'the test request is audited once');
select tests.authenticate_as('cstaff');
select is((select count(*)::int from public.ask_mu_audit_entries(p_area => 'sources')), 0,
  'office staff read no source entries');

select tests.authenticate_as('cadmin');
select is(
  (select array_agg(distinct action order by action) from public.ask_mu_audit_entries(p_area => 'sources')),
  array['source.fetch', 'source.settings', 'source.test_alert'], 'the Sources area holds every source action');

select * from finish();

ROLLBACK;
