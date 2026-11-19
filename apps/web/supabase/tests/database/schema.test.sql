BEGIN;

select no_plan();

select tables_are('public', array[
  'accounts', 'app_settings', 'ask_mu_profiles', 'audit_log', 'chat_event_salts', 'chat_events', 'chat_questions', 'chat_reports', 'chat_unanswered', 'chat_votes',
  'content', 'knowledge_sources', 'notice_sources', 'notices', 'source_tests', 'sources', 'taught_questions'
], 'Only Ask MU tables remain');

select tests.rls_enabled('public', 'accounts');

-- Guests read notices and content (FR-ACC-01), so anon has schema usage. ask-mu-accounts.test.sql pins which tables it reaches.
SELECT schema_privs_are('public', 'anon', Array ['USAGE'], 'Anon should only have usage on the public schema');

select hasnt_schema('kit', 'The kit schema is gone');

SELECT *
FROM finish();

ROLLBACK;
