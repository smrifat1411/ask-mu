BEGIN;

select no_plan();

select tests.create_supabase_user('dadmin', 'dadmin@test.com');
update public.ask_mu_profiles set role = 'admin', status = 'approved', onboarded_at = now()
  where account_id = tests.get_supabase_uid('dadmin');

insert into public.content (kind, key, topic, title_en, title_bn, body_en, body_bn, office, last_reviewed_at, owner) values
  ('directory', 'd-cse-a', 'find_teacher', 'Bushra Azmat Hussain', 'বুশরা আজমত হুসাইন', 'Lecturer', 'প্রভাষক', 'Department of Computer Science & Engineering', now(), tests.get_supabase_uid('dadmin')),
  ('directory', 'd-cse-b', 'find_teacher', 'Kabir Hussain Chowdhury', 'কবির হোসেন চৌধুরী', 'Professor', 'অধ্যাপক', 'Department of Computer Science & Engineering', now(), tests.get_supabase_uid('dadmin')),
  ('directory', 'd-eee-rahman', 'find_teacher', 'Ahmed Istiakur Rahman', 'আহমেদ ইশতিয়াকুর রহমান', 'Lecturer', 'প্রভাষক', 'Department of Electrical & Electronic Engineering', now(), tests.get_supabase_uid('dadmin')),
  ('directory', 'd-law', 'find_teacher', 'Riashad Azim', 'রিয়াশাদ আজিম', 'Lecturer', 'প্রভাষক', 'Department of Law & Justice', now(), tests.get_supabase_uid('dadmin')),
  ('directory', 'd-registrar', 'find_office', 'Registrar Office contact', 'রেজিস্ট্রার অফিসের যোগাযোগ', 'Contact', 'যোগাযোগ', 'Office of the Registrar', now(), tests.get_supabase_uid('dadmin')),
  ('directory', 'd-registrar-staff', 'find_office', 'Nahid Ahmed', 'নাহিদ আহমেদ', 'Officer', 'কর্মকর্তা', 'Office of the Registrar', now(), tests.get_supabase_uid('dadmin'));

insert into public.content (kind, key, topic, title_en, title_bn, body_en, body_bn, office) values
  ('directory', 'd-cse-draft', 'find_teacher', 'Draft Person', 'খসড়া মানুষ', 'Lecturer', 'প্রভাষক', 'Department of Computer Science & Engineering');

-- Two rows the vector cannot tell apart, as with "cse": Masters scores higher, Honours names CSE
insert into public.content (kind, key, topic, title_en, title_bn, body_en, body_bn, embedding_en, last_reviewed_at, owner) values
  ('admission', 'd-masters', 'programmes', 'Masters programmes', 'মাস্টার্স প্রোগ্রাম', 'MBA, LL.M.', 'এমবিএ',
    ('[1,' || repeat('0,', 382) || '0]')::extensions.vector, now(), tests.get_supabase_uid('dadmin')),
  ('admission', 'd-honours', 'programmes', 'Honours programmes', 'অনার্স প্রোগ্রাম', 'BSc. in Computer Science & Engineering', 'বিএসসি',
    ('[0.96,0.28,' || repeat('0,', 381) || '0]')::extensions.vector, now(), tests.get_supabase_uid('dadmin'));

set local role service_role;

-- Which department a text names
select is((select array_agg(o) from public.ask_mu_departments_in('cse faculty list?') o),
  array['Department of Computer Science & Engineering'], 'a short name names its department');
select is((select array_agg(o) from public.ask_mu_departments_in('সিএসই এর শিক্ষক') o),
  array['Department of Computer Science & Engineering'], 'so does the Bangla short name');
select is((select array_agg(o) from public.ask_mu_departments_in('cse-er teacher') o),
  array['Department of Computer Science & Engineering'], 'a suffix after a hyphen does not hide it');
select is((select array_agg(o) from public.ask_mu_departments_in('BSc. in Computer Science & Engineering') o),
  array['Department of Computer Science & Engineering'], 'the department''s own words name it');
select is((select array_agg(o) from public.ask_mu_departments_in('LL.B. (Hons.)') o),
  array['Department of Law & Justice'], 'LL.B. names Law');
select is((select count(*)::int from public.ask_mu_departments_in('LL.M. (1 Year)')), 0, 'LL.M. does not');
select is((select count(*)::int from public.ask_mu_departments_in('a lawyer')), 0, 'law inside another word does not');
select is((select count(*)::int from public.ask_mu_departments_in('head of department ke')), 0, 'the word department names none');

-- Directory: a department question finds its people, tied, and drafts stay out
select is(
  (select array_agg(key order by key) from public.ask_mu_search_directory('cse faculty list?', 10)),
  array['d-cse-a', 'd-cse-b'], 'a department question finds the department''s people and no draft');
select is(
  (select count(distinct score)::int from public.ask_mu_search_directory('CSE teachers', 10)), 1,
  'they tie, so the chat shows some and links the Directory');
select is((select key from public.ask_mu_search_directory('Bushra CSE', 1)), 'd-cse-a',
  'a name and its department rank that person first');
select is((select key from public.ask_mu_search_directory('Rahman CSE', 1)), 'd-eee-rahman',
  'a name outranks a department, so a Rahman from EEE comes before CSE''s other people');
select is((select key from public.ask_mu_search_directory('law teacher', 1)), 'd-law',
  'a 3-letter department word finds it');
select is((select key from public.ask_mu_search_directory('registrar office', 1)), 'd-registrar',
  'an office question still puts the contact row first');

-- Content: the row that names the department passes the one the vector put just ahead
select is(
  (select array_agg(key) from public.ask_mu_search_content(('[1,' || repeat('0,', 382) || '0]')::extensions.vector, 'programmes', 2)),
  array['d-masters', 'd-honours'], 'with no question text the vector alone ranks');
select is(
  (select array_agg(key) from public.ask_mu_search_content(('[1,' || repeat('0,', 382) || '0]')::extensions.vector, 'programmes', 2, 'cse')),
  array['d-honours', 'd-masters'], 'a question naming CSE puts the row that names it first');
select is(
  (select round(score::numeric, 2) from public.ask_mu_search_content(('[1,' || repeat('0,', 382) || '0]')::extensions.vector, 'programmes', 1, 'cse')),
  1.01, 'by 0.05');
select is(
  (select array_agg(key) from public.ask_mu_search_content(('[1,' || repeat('0,', 382) || '0]')::extensions.vector, 'programmes', 2, 'mba fee')),
  array['d-masters', 'd-honours'], 'a question naming no department changes nothing');

reset role;

-- Helpers are for the server, like the searches
set local role anon;
select throws_ok($$ select * from public.ask_mu_departments_in('cse') $$, '42501', null, 'a guest cannot call the helper');
reset role;

select * from finish();

ROLLBACK;
