BEGIN;

select no_plan();

select tests.create_supabase_user('wadmin', 'wadmin@test.com');

update public.ask_mu_profiles set role = 'admin', status = 'approved', onboarded_at = now()
  where account_id = tests.get_supabase_uid('wadmin');

-- A collector's answer to the newest test, as website.py writes it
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

-- ---- The rules the database keeps ---------------------------------------------------------
select is((select config ->> 'reader' from public.sources where name = 'MU Website Notices'), 'mu',
  'the university listing reads with the built-in reader');

select lives_ok($$ insert into public.sources (kind, name, url, config)
  values ('website', 'Rule feed', 'https://news.example.org/feed', '{"reader": "feed", "trust": "unverified"}') $$,
  'any https site, as a feed');
select lives_ok($$ insert into public.sources (kind, name, url, config)
  values ('website', 'Rule listing', 'https://news.example.org/notices',
    '{"reader": "selectors", "trust": "unverified", "selectors": {"link": "ul a", "title": "h1"}}') $$,
  'or as a listing with its selectors');

select throws_ok($$ insert into public.sources (kind, name, url, config)
  values ('website', 'A port', 'https://news.example.org:5432/feed', '{"reader": "feed"}') $$,
  '23514', null, 'no port in the address');
select throws_ok($$ insert into public.sources (kind, name, url, config)
  values ('website', 'A user', 'https://user@10.0.0.1/feed', '{"reader": "feed"}') $$,
  '23514', null, 'no user name in the address');
select throws_ok($$ insert into public.sources (kind, name, url, config)
  values ('website', 'Plain http', 'http://news.example.org/feed2', '{"reader": "feed"}') $$,
  '23514', null, 'https only');
select throws_ok($$ insert into public.sources (kind, name, url, config)
  values ('website', 'No title', 'https://news.example.org/n2', '{"reader": "selectors", "selectors": {"link": "a"}}') $$,
  '23514', null, 'a listing of another site needs its link and title selectors');
select throws_ok($$ insert into public.sources (kind, name, url, config)
  values ('website', 'Extra part', 'https://news.example.org/n3',
    '{"reader": "selectors", "selectors": {"link": "a", "title": "h1", "script": "x"}}') $$,
  '23514', null, 'and only the four parts');
select throws_ok($$ insert into public.sources (kind, name, url, config)
  values ('website', 'Built in', 'https://news.example.org/sites/cse/announcement', '{"reader": "mu"}') $$,
  '23514', null, 'the built-in reader only on metrouni.edu.bd');
select throws_ok($$ insert into public.sources (kind, name, url, config)
  values ('website', 'Unknown reader', 'https://news.example.org/n4', '{"reader": "rss"}') $$,
  '23514', null, 'a reader the collector has');
select throws_ok($$ insert into public.sources (kind, name, url, config)
  values ('website', 'Official elsewhere', 'https://news.example.org/n5', '{"reader": "feed", "trust": "official"}') $$,
  '23514', null, 'Official only for metrouni.edu.bd');
select throws_ok($$ insert into public.sources (kind, name, url, config)
  values ('website', 'Kinds elsewhere', 'https://news.example.org/n6', '{"reader": "feed", "kinds": ["notice_board"]}') $$,
  '23514', null, 'notice kinds only for the university layout');
select ok(has_column_privilege('ask_mu_collector', 'public.source_tests', 'selectors', 'select'),
  'a collector reads the selectors it tests');

-- A check runs as the role that writes the row: the collector marks every run on its source
set local role ask_mu_collector;
select lives_ok($$ update public.sources set last_success_at = now() where name in ('Rule feed', 'Rule listing') $$,
  'a collector marks a run of another site''s source');
reset role;

-- ---- Asking for a test ----------------------------------------------------------------------
select tests.authenticate_as('wadmin');
select throws_ok($$ select public.ask_mu_request_source_test('website', 'https://news.example.org/a', 'rss') $$,
  'ask_mu_invalid_input', 'a listing or a feed');

insert into t select public.ask_mu_request_source_test('website', 'https://news.example.org/notices2', 'listing', '{"link": "ul a"}');
select is((select row(state, error)::text from public.ask_mu_source_test((select id from t))), '(failed,ask_mu_test_need_selectors)',
  'another site needs its link and title selectors, at once');

set local role postgres;
select pg_temp.later();
select tests.authenticate_as('wadmin');
delete from t;
insert into t select public.ask_mu_request_source_test('website', 'https://10.0.0.1:5432/x', 'listing', '{"link": "a", "title": "h1"}');
select is((select row(state, error)::text from public.ask_mu_source_test((select id from t))), '(failed,ask_mu_test_address)',
  'an address with a port fails at once');

-- ---- Another site's listing: test, then save ---------------------------------------------
set local role postgres;
select pg_temp.later();
select tests.authenticate_as('wadmin');
delete from t;
insert into t select public.ask_mu_request_source_test('website', 'HTTPS://news.example.org/list/', 'listing',
  '{"link": " ul a ", "title": "h1", "date": ""}');

set local role postgres;
select is((select row(address, reader)::text from public.source_tests where id = (select id from t)),
  '(https://news.example.org/list,selectors)', 'another site''s listing is read with selectors');
select is((select selectors from public.source_tests where id = (select id from t)), '{"link": "ul a", "title": "h1"}'::jsonb,
  'kept trimmed, the empty ones left out');

set local role ask_mu_collector;
select pg_temp.answer('ok', '{"found": 8}', null);
reset role;

select tests.authenticate_as('wadmin');
select throws_ok($$ select public.ask_mu_add_source((select id from t), 'News listing', 'official', null, array[]::text[], 15) $$,
  'ask_mu_source_official_host', 'Official only for metrouni.edu.bd');
select throws_ok($$ select public.ask_mu_add_source((select id from t), 'News listing', 'unverified', null, array['notice_board'], 15) $$,
  'ask_mu_invalid_input', 'no notice kinds for another site');
select lives_ok($$ select public.ask_mu_add_source((select id from t), 'News listing', 'unverified', 'cse', array[]::text[], 30) $$,
  'an admin saves a tested listing of another site');
select is(
  (select row(url, reader, selectors, trust, kinds, every_minutes)::text from public.ask_mu_source_health() where name = 'News listing'),
  row('https://news.example.org/list', 'selectors', '{"link": "ul a", "title": "h1"}'::jsonb, 'unverified', null::text[], 30)::text,
  'the source holds the address and the selectors that were tested');

-- ---- A feed --------------------------------------------------------------------------------
set local role postgres;
select pg_temp.later();
select tests.authenticate_as('wadmin');
delete from t;
insert into t select public.ask_mu_request_source_test('website', 'https://news.example.org/rss.xml', 'feed', '{"link": "a", "title": "h1"}');

set local role postgres;
select is((select row(reader, selectors)::text from public.source_tests where id = (select id from t)), '(feed,)',
  'a feed has no selectors');

set local role ask_mu_collector;
select pg_temp.answer('ok', '{"found": 12}', null);
reset role;

select tests.authenticate_as('wadmin');
select lives_ok($$ select public.ask_mu_add_source((select id from t), 'News feed', 'unverified', null, array[]::text[], 60) $$,
  'an admin saves a tested feed');
select is((select reader from public.ask_mu_source_health() where name = 'News feed'), 'feed', 'read as a feed');

-- ---- The university's listings keep the built-in reader ------------------------------------
set local role postgres;
select pg_temp.later();
select tests.authenticate_as('wadmin');
delete from t;
insert into t select public.ask_mu_request_source_test('website', 'https://metrouni.edu.bd/sites/eee/announcement', 'listing',
  '{"link": "a", "title": "h1"}');

set local role postgres;
select is((select row(reader, selectors)::text from public.source_tests where id = (select id from t)), '(mu,)',
  'a metrouni.edu.bd announcement listing reads with the built-in reader');

-- ---- Settings -----------------------------------------------------------------------------
select tests.authenticate_as('wadmin');
select throws_ok($$ select public.ask_mu_update_source((select id from public.ask_mu_source_health() where name = 'News listing'),
  'News listing', 'official', null, array[]::text[], 30, 2, 10, true) $$,
  'ask_mu_source_official_host', 'Settings cannot make another site Official');
select throws_ok($$ select public.ask_mu_update_source((select id from public.ask_mu_source_health() where name = 'News listing'),
  'News listing', 'unverified', null, array['notice_board'], 30, 2, 10, true) $$,
  'ask_mu_invalid_input', 'nor give it notice kinds');
select lives_ok($$ select public.ask_mu_update_source((select id from public.ask_mu_source_health() where name = 'News listing'),
  'News listing', 'unverified', null, array[]::text[], 60, 3, 10, true) $$,
  'its other settings change as before');
select is((select row(every_minutes, delay_seconds, selectors ->> 'link')::text from public.ask_mu_source_health() where name = 'News listing'),
  '(60,3,"ul a")', 'and the selectors stay');

select * from finish();

ROLLBACK;
