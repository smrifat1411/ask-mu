BEGIN;

select no_plan();

--- we insert a user into auth.users and return the id into user_id to use

select tests.create_supabase_user('test1', 'test1@test.com');

select tests.create_supabase_user('test2');

------------
--- Primary Owner
------------
select tests.authenticate_as('test1');

-- should create the personal account automatically with the same ID as the user
SELECT row_eq(
   $$ select id, primary_owner_user_id, name from public.accounts $$,
   ROW (tests.get_supabase_uid('test1'), tests.get_supabase_uid('test1'), 'test1'::varchar),
   'Inserting a user should create one account, which only that user can see'
);

-- anon users should not be able to see the personal account

set local role anon;

SELECT throws_ok(
   $$ select * from public.accounts order by created_at desc limit 1 $$,
    'permission denied for table accounts'
);

-- the primary owner should be able to see the personal account

select tests.authenticate_as('test1');

SELECT isnt_empty(
   $$ select * from public.accounts where primary_owner_user_id = tests.get_supabase_uid('test1') $$,
    'The primary owner should be able to see the personal account'
);

------------
--- Other Users

-- other users should not be able to see the personal account

select tests.authenticate_as('test2');

SELECT is_empty(
   $$ select * from public.accounts where primary_owner_user_id = tests.get_supabase_uid('test1') $$,
    'Other users should not be able to see the personal account'
);

-- other users cannot change it either: the update finds no row, and nothing moves
update public.accounts set name = 'stolen' where id = tests.get_supabase_uid('test1');

select tests.authenticate_as('test1');

SELECT is(
   (select name::text from public.accounts where id = tests.get_supabase_uid('test1')), 'test1',
   'Other users should not be able to change the personal account'
);

------------
--- What the owner may change
------------

SELECT lives_ok(
   $$ update public.accounts set name = 'New Name' where id = tests.get_supabase_uid('test1') $$,
   'The owner can change their display name'
);

SELECT is(
   (select name::text from public.accounts where id = tests.get_supabase_uid('test1')), 'New Name',
   'The new display name is saved'
);

SELECT throws_ok(
   $$ update public.accounts set email = 'other@test.com' where id = tests.get_supabase_uid('test1') $$,
   'permission denied for table accounts',
   'The owner cannot change their email here'
);

SELECT throws_ok(
   $$ update public.accounts set primary_owner_user_id = tests.get_supabase_uid('test2') where id = tests.get_supabase_uid('test1') $$,
   'permission denied for table accounts',
   'The owner cannot hand the account to someone else'
);

SELECT throws_ok(
   $$ update public.accounts set picture_url = 'https://evil.test/a.png' where id = tests.get_supabase_uid('test1') $$,
   'permission denied for table accounts',
   'The owner cannot point their picture anywhere'
);

SELECT throws_ok(
   $$ insert into public.accounts (id, primary_owner_user_id, name) values (gen_random_uuid(), tests.get_supabase_uid('test1'), 'x') $$,
   'permission denied for table accounts',
   'Nobody creates an account directly'
);

SELECT throws_ok(
   $$ delete from public.accounts where id = tests.get_supabase_uid('test1') $$,
   'permission denied for table accounts',
   'Nobody deletes an account directly'
);

------------
--- Email changes
------------

select tests.clear_authentication();
set local role postgres;

update auth.users set email = 'changed@test.com' where id = tests.get_supabase_uid('test1');

SELECT is(
   (select email::text from public.accounts where id = tests.get_supabase_uid('test1')), 'changed@test.com',
   'A new login email reaches the account'
);

------------
--- Deleting the user
------------

delete from auth.users where email = 'changed@test.com';

SELECT is_empty(
   $$ select * from public.accounts where email = 'changed@test.com' $$,
   'Deleting a user removes their account'
);

SELECT is_empty(
   $$ select * from public.ask_mu_profiles where account_id not in (select id from public.accounts) $$,
   'Deleting a user removes their profile'
);

SELECT *
FROM finish();

ROLLBACK;