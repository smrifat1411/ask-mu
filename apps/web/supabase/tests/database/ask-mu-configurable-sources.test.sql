BEGIN;

select no_plan();

select tests.create_supabase_user('sadmin', 'sadmin@test.com');
select tests.create_supabase_user('sadmin2', 'sadmin2@test.com');
select tests.create_supabase_user('sstaff', 'sstaff@test.com');

update public.ask_mu_profiles set role = 'admin', status = 'approved', onboarded_at = now()
  where account_id in (tests.get_supabase_uid('sadmin'), tests.get_supabase_uid('sadmin2'));
update public.ask_mu_profiles set role = 'staff', status = 'approved', office = 'Library', onboarded_at = now()
  where account_id = tests.get_supabase_uid('sstaff');

create temp table ids as
  select (select id from public.sources where name = 'MU Website Notices') as web,
    (select id from public.sources where name = 'MU Page Check') as pages,
    (select id from public.sources where name = 'WhatsApp') as forwarded;
grant select on ids to authenticated;

-- A collector's answer to the newest test, as website.py and the monitor write it
create function pg_temp.answer (p_state text, p_result jsonb, p_error text) returns void language sql as $$
  update public.source_tests set started_at = now(), finished_at = now(), state = p_state, result = p_result, error = p_error
  where id = (select id from public.source_tests order by requested_at desc limit 1);
$$;
grant execute on function pg_temp.answer (text, jsonb, text) to ask_mu_collector;

-- Each request waits 5 seconds after the last; inside one transaction now() stands still
create function pg_temp.later () returns void language sql as $$
  update public.source_tests set requested_at = requested_at - interval '1 minute';
$$;

create temp table t (id uuid);
grant all on t to authenticated;

-- ---- Seeded rows and the rules a form could skip ----------------------------------------
select is((select config ->> 'trust' from public.sources where name = 'MU Website Notices'), 'official',
  'the website keeps its Official label as configuration');
select is((select config -> 'kinds' from public.sources where name = 'MU Website Notices'),
  '["notice_board", "exam_schedule", "class_routine"]'::jsonb, 'and the three kinds it collected in code');
select ok((select config ? 'page_check' from public.sources where name = 'MU Page Check'), 'the page check is found by its flag');
select is((select row(delay_seconds, pages_per_run)::text from public.sources where name = 'MU Website Notices'), '(2,10)',
  'the polite defaults: 2 seconds, 10 pages');

select throws_ok($$ insert into public.sources (kind, name, url) values ('website', 'Elsewhere', 'https://example.org/notices') $$,
  '23514', null, 'a listing only on metrouni.edu.bd, the one layout the collector reads');
select throws_ok($$ update public.sources set delay_seconds = 1 where name = 'MU Website Notices' $$,
  '23514', null, 'the database refuses less than 2 seconds between requests');
select throws_ok($$ update public.sources set pages_per_run = 11 where name = 'MU Website Notices' $$,
  '23514', null, 'and more than 10 listing pages a run');
select throws_ok($$ update public.sources set config = config || '{"kinds": ["press"]}' where name = 'MU Website Notices' $$,
  '23514', null, 'only the kinds the reader knows');
select throws_ok($$ update public.sources set config = config || '{"kinds": []}' where name = 'MU Website Notices' $$,
  '23514', null, 'and at least one');
select throws_ok($$ update public.sources set config = config || '{"trust": "trusted"}' where name = 'MU Website Notices' $$,
  '23514', null, 'Official or Unverified only');
select throws_ok($$ insert into public.sources (kind, name, config) values ('telegram', 'A channel', '{}') $$,
  '23514', null, 'a channel needs a chat ID or a username');
select throws_ok($$ insert into public.sources (kind, name, config) values ('telegram', 'mu website notices', '{"chat_id": "-1001"}') $$,
  '23505', null, 'two sources cannot share a name, in any case');
select throws_ok($$ update public.app_settings set monitor_every_minutes = 0 where id $$, '23514', null, 'a check at least every minute');
select throws_ok($$ update public.app_settings set alert_after_failures = 11 where id $$, '23514', null, 'at most 10 failures before an alert');
select throws_ok($$ update public.app_settings set backup_late_hours = 24 where id $$, '23514', null, 'a daily backup is late only after 25 hours');

select ok(has_column_privilege('ask_mu_collector', 'public.source_tests', 'result', 'update'), 'a collector writes what a test found');
select ok(not has_table_privilege('ask_mu_collector', 'public.source_tests', 'insert'), 'but asks for no test itself');
select ok(not has_table_privilege('ask_mu_collector', 'public.sources', 'insert'), 'and adds no source');
select ok(not has_table_privilege('authenticated', 'public.source_tests', 'select'), 'people read tests only through the function');

-- ---- Asking for a test --------------------------------------------------------------------
select tests.authenticate_as('sstaff');
select throws_ok($$ select public.ask_mu_request_source_test('website', 'https://metrouni.edu.bd/sites/cse/announcement') $$,
  'ask_mu_not_allowed', 'office staff cannot test a source');

select tests.authenticate_as('sadmin');
select throws_ok($$ select public.ask_mu_request_source_test('rss', 'https://metrouni.edu.bd/feed') $$,
  'ask_mu_invalid_input', 'a website or a channel, nothing else yet');
insert into t select public.ask_mu_request_source_test('website', 'http://metrouni.edu.bd/sites/cse/announcement');
select is((select row(waiting, state, error)::text from public.ask_mu_source_test((select id from t))), '(f,failed,ask_mu_test_https)',
  'plain http fails at once, with no collector');
select throws_ok($$ select public.ask_mu_request_source_test('website', 'https://metrouni.edu.bd/sites/cse/announcement') $$,
  'ask_mu_too_soon', 'one request every 5 seconds');

set local role postgres;
select pg_temp.later();
select tests.authenticate_as('sadmin');
delete from t;
insert into t select public.ask_mu_request_source_test('website', 'https://metrouni.edu.bd/sites/university/announcement/');
select is((select row(state, error, result ->> 'name')::text from public.ask_mu_source_test((select id from t))),
  '(failed,ask_mu_source_exists,"MU Website Notices")', 'an address already read is refused, named');

set local role postgres;
select pg_temp.later();
select tests.authenticate_as('sadmin');
delete from t;
insert into t select public.ask_mu_request_source_test('telegram', '@ab');
select is((select error from public.ask_mu_source_test((select id from t))), 'ask_mu_test_telegram_handle', 'a handle Telegram would not allow');

-- ---- A website: test, then save ---------------------------------------------------------
set local role postgres;
select pg_temp.later();
select tests.authenticate_as('sadmin');
delete from t;
insert into t select public.ask_mu_request_source_test('website', 'https://metrouni.edu.bd/sites/cse/announcement');
select is((select row(waiting, state)::text from public.ask_mu_source_test((select id from t))), '(t,)', 'waiting for a collector');
select throws_ok($$ select public.ask_mu_request_source_test('website', 'https://metrouni.edu.bd/sites/eee/announcement') $$,
  'ask_mu_too_soon', 'one test at a time');
select throws_ok($$ select public.ask_mu_add_source((select id from t), 'CSE Department Notices', 'official', 'cse', array['notice_board'], 15) $$,
  'ask_mu_test_first', 'no Save before the test has an answer');

select tests.authenticate_as('sadmin2');
select is((select count(*)::int from public.ask_mu_source_test((select id from t))), 0, 'another admin cannot read the test');

set local role ask_mu_collector;
select pg_temp.answer('ok', '{"found": 10}', null);
reset role;

select tests.authenticate_as('sadmin2');
select throws_ok($$ select public.ask_mu_add_source((select id from t), 'CSE Department Notices', 'official', 'cse', array['notice_board'], 15) $$,
  'ask_mu_test_first', 'nor save with it');

select tests.authenticate_as('sadmin');
select throws_ok($$ select public.ask_mu_add_source((select id from t), 'CS', 'official', 'cse', array['notice_board'], 15) $$,
  'ask_mu_invalid_input', 'a name of 3 to 60 characters');
select throws_ok($$ select public.ask_mu_add_source((select id from t), 'mu page check', 'official', 'cse', array['notice_board'], 15) $$,
  'ask_mu_source_name_taken', 'a name no other source has');
select throws_ok($$ select public.ask_mu_add_source((select id from t), 'CSE Department Notices', 'official', 'cse', array['notice_board'], 10) $$,
  'ask_mu_invalid_input', '5, 15, 30 or 60 minutes');
select throws_ok($$ select public.ask_mu_add_source((select id from t), 'CSE Department Notices', 'official', 'cse', array[]::text[], 15) $$,
  'ask_mu_invalid_input', 'at least one kind');
select lives_ok($$ select public.ask_mu_add_source((select id from t), 'CSE Department Notices', 'official', 'cse', array['notice_board', 'class_routine'], 15) $$,
  'an admin saves a tested listing');
select throws_ok($$ select public.ask_mu_add_source((select id from t), 'CSE Notices Again', 'official', null, array['notice_board'], 15) $$,
  'ask_mu_test_first', 'one test, one source');

select is(
  (select row(url, trust, department, kinds, every_minutes, delay_seconds, pages_per_run, fetch_state)::text
   from public.ask_mu_source_health() where name = 'CSE Department Notices'),
  row('https://metrouni.edu.bd/sites/cse/announcement', 'official', 'cse'::public.ask_mu_department,
    array['notice_board', 'class_routine'], 15, 2, 10, null::text)::text,
  'the source holds what was tested and chosen, with the polite defaults');

set local role postgres;
select is((select count(*)::int from public.audit_log where action = 'source.add' and entity_id = 'CSE Department Notices'
  and actor = tests.get_supabase_uid('sadmin')), 1, 'adding is audited');
-- Health counts the next run from now: the collector picks it up at its next tick
select is((select run_started_at from public.sources where name = 'CSE Department Notices'), null, 'never run, so due at once');

-- ---- A channel before the bot is set up --------------------------------------------------
select pg_temp.later();
select tests.authenticate_as('sadmin');
delete from t;
insert into t select public.ask_mu_request_source_test('telegram', '@MU_CSE58_Test');
set local role ask_mu_collector;
select pg_temp.answer('unchecked', null, null);
reset role;
select tests.authenticate_as('sadmin');
select lives_ok($$ select public.ask_mu_add_source((select id from t), 'CSE 58 channel', 'unverified', 'cse', null, null) $$,
  'a channel may be saved before the bot can check it');
select is(
  (select row(channel, trust, every_minutes, url)::text from public.ask_mu_source_health() where name = 'CSE 58 channel'),
  '(@mu_cse58_test,unverified,,https://t.me/MU_CSE58_Test)', 'kept by username, read as posts arrive');

set local role postgres;
select pg_temp.later();
select tests.authenticate_as('sadmin');
delete from t;
insert into t select public.ask_mu_request_source_test('telegram', '@mu_cse58_TEST');
select is((select error from public.ask_mu_source_test((select id from t))), 'ask_mu_source_exists', 'the same channel in other letters is the same');

-- ---- Settings --------------------------------------------------------------------------------
select throws_ok($$ select public.ask_mu_update_source((select id from public.sources where name = 'CSE Department Notices'),
  'MU Website Notices', 'official', 'cse', array['notice_board'], 15, 2, 10, true) $$, 'ask_mu_source_name_taken', 'no rename onto another source');
select throws_ok($$ select public.ask_mu_update_source((select id from public.sources where name = 'CSE Department Notices'),
  'CSE Department Notices', 'official', 'cse', array['notice_board'], 15, 1, 10, true) $$, '23514', null, 'the 2 second floor holds here too');
select throws_ok($$ select public.ask_mu_update_source((select id from public.sources where name = 'CSE 58 channel'),
  'CSE 58 channel', 'unverified', 'cse', null, 5, 2, 10, true) $$, 'ask_mu_invalid_input', 'a channel has no interval');
select throws_ok($$ select public.ask_mu_update_source((select pages from ids), 'Page Check', null, null, null, 1440, 2, 10, true) $$,
  'ask_mu_invalid_input', 'the page check keeps its name');
select lives_ok($$ select public.ask_mu_update_source((select id from public.sources where name = 'CSE Department Notices'),
  'CSE Notices', 'unverified', null, array['notice_board'], 30, 3, 5, true) $$, 'an admin changes the details');
select is(
  (select row(trust, department, kinds, every_minutes, delay_seconds, pages_per_run)::text from public.ask_mu_source_health() where name = 'CSE Notices'),
  row('unverified', null::public.ask_mu_department, array['notice_board'], 30, 3, 5)::text, 'saved as chosen');

set local role postgres;
select is(
  (select row(old_value, new_value)::text from public.audit_log where action = 'source.settings' and entity_id = 'CSE Notices'),
  row('{"name": "CSE Department Notices", "trust": "official", "kinds": ["notice_board", "class_routine"], "department": "cse", "delay_seconds": 2, "every_minutes": 15, "pages_per_run": 10}'::jsonb,
    '{"name": "CSE Notices", "trust": "unverified", "kinds": ["notice_board"], "department": "all", "delay_seconds": 3, "every_minutes": 30, "pages_per_run": 5}'::jsonb)::text,
  'the audit entry holds each change, before and after');

-- ---- Archive and Restore -------------------------------------------------------------------
select tests.authenticate_as('sadmin');
select throws_ok($$ select public.ask_mu_archive_source((select pages from ids)) $$, 'ask_mu_invalid_input', 'the page check is not archived');
select throws_ok($$ select public.ask_mu_archive_source((select forwarded from ids)) $$, 'ask_mu_invalid_input', 'nor a forwarded source');
select lives_ok($$ select public.ask_mu_archive_source((select id from public.sources where name = 'CSE Notices')) $$, 'an admin archives a source');
select is(
  (select row(archived_at is not null, archived_by, behind, next_run_at is null, fetch_state)::text from public.ask_mu_source_health() where name = 'CSE Notices'),
  '(t,sadmin,f,t,)', 'archived, by whom; never behind, never due');
select throws_ok($$ select public.ask_mu_request_fetch((select id from public.sources where name = 'CSE Notices')) $$,
  'ask_mu_invalid_input', 'an archived source does not fetch');
select throws_ok($$ select public.ask_mu_update_source((select id from public.sources where name = 'CSE Notices'),
  'CSE Notices', 'unverified', null, array['notice_board'], 30, 3, 5, true) $$, 'ask_mu_invalid_input', 'nor change');
select is((select (array_agg(name))[count(*)] from public.ask_mu_source_health()), 'CSE Notices',
  'archived sources come last');

set local role postgres;
select pg_temp.later();
select tests.authenticate_as('sadmin');
delete from t;
insert into t select public.ask_mu_request_source_test('website', 'https://metrouni.edu.bd/sites/cse/announcement');
select is((select row(error, result ->> 'name')::text from public.ask_mu_source_test((select id from t))),
  '(ask_mu_source_archived,"CSE Notices")', 'adding it again says to restore it');

select lives_ok($$ select public.ask_mu_restore_source((select id from public.sources where name = 'CSE Notices')) $$, 'an admin restores it');
select is(
  (select row(archived_at, is_active, paused_by is not null)::text from public.ask_mu_source_health() where name = 'CSE Notices'),
  '(,f,t)', 'back paused, and the page says who paused it');
select throws_ok($$ select public.ask_mu_restore_source((select id from public.sources where name = 'CSE Notices')) $$,
  'ask_mu_invalid_input', 'only an archived source is restored');

-- ---- A test no collector answers ------------------------------------------------------------
set local role postgres;
update public.source_tests set requested_at = now() - interval '3 minutes', finished_at = null, state = null, error = null
  where id = (select id from t);
select tests.authenticate_as('sadmin');
select is((select row(waiting, state, error)::text from public.ask_mu_source_test((select id from t))), '(f,failed,ask_mu_test_timeout)',
  'after 2 minutes with no collector, the test has failed');

-- ---- The alert rules ------------------------------------------------------------------------
select tests.authenticate_as('sstaff');
select throws_ok($$ select public.ask_mu_set_monitor(1, 3, 30) $$, 'ask_mu_not_allowed', 'office staff cannot change the alert rules');

select tests.authenticate_as('sadmin');
select is((select row(monitor_every_minutes, alert_after_failures, backup_late_hours)::text from public.ask_mu_alert_state()), '(5,2,26)',
  'the rules start as the monitor had them in code');
select throws_ok($$ select public.ask_mu_set_monitor(0, 2, 26) $$, '23514', null, 'the floors hold');
select lives_ok($$ select public.ask_mu_set_monitor(5, 2, 26) $$, 'saving what is set is harmless');
select lives_ok($$ select public.ask_mu_set_monitor(1, 3, 30) $$, 'an admin sets new rules');

set local role ask_mu_collector;
select is((select row(every_minutes, alert_after, backup_hours)::text from public.ask_mu_monitor_tick(false)), '(1,3,30)',
  'the monitor reads them at its next tick');
reset role;

set local role postgres;
select is((select count(*)::int from public.audit_log where action = 'source.monitor'), 1, 'one audit entry, none for the unchanged save');

select tests.authenticate_as('sadmin');
select ok(
  (select array_agg(distinct action order by action) from public.ask_mu_audit_entries(p_area => 'sources'))
    @> array['source.add', 'source.archive', 'source.monitor', 'source.restore', 'source.settings'],
  'the Sources area holds the new actions');

select * from finish();

ROLLBACK;
