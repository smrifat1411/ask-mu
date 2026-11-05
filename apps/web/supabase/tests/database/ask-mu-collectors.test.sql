BEGIN;

select no_plan();

-- ---- The collector role reaches notices and nothing else --------------------
select ok(not has_table_privilege('ask_mu_collector', 'public.ask_mu_profiles', 'select'),
  'a collector cannot read profiles');
select ok(not has_table_privilege('ask_mu_collector', 'public.audit_log', 'select'),
  'a collector cannot read the audit log');
select ok(not has_table_privilege('ask_mu_collector', 'auth.users', 'select'),
  'a collector cannot read accounts');
select ok(not has_table_privilege('ask_mu_collector', 'public.notices', 'delete'),
  'a collector cannot delete a notice');
select ok(not has_table_privilege('ask_mu_collector', 'public.sources', 'insert'),
  'a collector cannot add a source');
select ok(not has_column_privilege('ask_mu_collector', 'public.sources', 'config', 'update'),
  'a collector cannot change what a source trusts');
select ok(not has_column_privilege('ask_mu_collector', 'public.sources', 'is_active', 'update'),
  'a collector cannot switch a source on');
select ok(has_column_privilege('ask_mu_collector', 'public.sources', 'last_success_at', 'update'),
  'a collector can report its health');

select is(
  (select rolcanlogin from pg_roles where rolname = 'ask_mu_collector'), false,
  'the role has no login until production gives it one');

-- ---- The website source exists after the migrations -------------------------
select is(
  (select count(*)::int from public.sources where kind = 'website' and name = 'MU Website Notices'),
  1, 'the website source is seeded once');

-- ---- A channel can be connected only once -----------------------------------
insert into public.sources (kind, name, config)
  values ('telegram', 'Test channel', '{"chat_id": "-100"}');

select throws_ok(
  $$ insert into public.sources (kind, name, config) values ('telegram', 'Copy', '{"chat_id": "-100"}') $$,
  '23505', null, 'one chat cannot be two sources');

-- ---- Which sources are behind, as a guest sees it ---------------------------
insert into public.sources (kind, name, last_success_at, config, is_active) values
  ('other', 'test-fresh', now() - interval '30 minutes', '{}', true),
  ('other', 'test-stale', now() - interval '2 hours', '{}', true),
  ('other', 'test-never', null, '{}', true),
  ('other', 'test-off', now() - interval '2 hours', '{}', false);

update public.sources set last_failure_at = now(), last_error = 'secret detail'
  where name = 'test-stale';

set local role anon;

select is(
  (select array_agg(name order by name) from public.ask_mu_sources_behind()
   where name like 'test-%' or name = 'Test channel'),
  array['Test channel', 'test-never', 'test-stale'],
  'a guest sees sources with no success in the last hour, and only active ones');

select is(
  (select count(*)::int from public.ask_mu_sources_behind() where name in ('WhatsApp', 'Telegram')),
  0, 'forwarding channels are never behind, because nothing collects them');

select is(
  (select count(*)::int from information_schema.columns c
   where c.table_name = 'sources' and c.column_name = 'last_error'
     and has_column_privilege('anon', 'public.sources', 'last_error', 'select')),
  0, 'a guest cannot read last_error');

select throws_ok(
  $$ select * from public.sources $$,
  '42501', null, 'a guest cannot read sources directly');

reset role;

select * from finish();

ROLLBACK;
