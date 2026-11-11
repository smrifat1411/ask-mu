-- Seed data every environment gets, beside seed.sql (local test users only). The deploy's
-- seed job runs this file when RUN_SEEDS=true (deploy/RUNBOOK.md, "Seeded accounts").
--
-- The first admin, with the default password in the runbook: change it after the first
-- sign-in. An account that already exists is never touched, so a changed password,
-- role or approval stays as it is; running this again changes nothing.
-- The user is inserted the way seed.sql (MakerKit's) does it; the sign-up triggers make
-- its account and profile, and the profile is then made an approved admin.

do $$
declare
  admin_email constant text := 'smrifat1411@gmail.com';
  admin_id uuid := gen_random_uuid();
begin
  if exists (select 1 from auth.users where email = admin_email) then
    raise notice 'Seed: % exists, left as it is', admin_email;
    return;
  end if;

  insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
                          confirmation_token, recovery_token, email_change_token_new, email_change,
                          email_change_token_current, phone_change, phone_change_token,
                          reauthentication_token, raw_app_meta_data, raw_user_meta_data,
                          created_at, updated_at, is_sso_user, is_anonymous)
  values ('00000000-0000-0000-0000-000000000000', admin_id, 'authenticated', 'authenticated',
          admin_email, extensions.crypt('pDx1NwI4fSMvzC', extensions.gen_salt('bf', 10)), now(),
          '', '', '', '', '', '', '', '',
          '{"provider": "email", "providers": ["email"]}',
          jsonb_build_object('sub', admin_id::text, 'email', admin_email,
                             'email_verified', true, 'phone_verified', false),
          now(), now(), false, false);

  insert into auth.identities (id, provider_id, user_id, identity_data, provider,
                               last_sign_in_at, created_at, updated_at)
  values (gen_random_uuid(), admin_id::text, admin_id,
          jsonb_build_object('sub', admin_id::text, 'email', admin_email,
                             'email_verified', true, 'phone_verified', false),
          'email', now(), now(), now());

  update public.ask_mu_profiles p
  set role = 'admin', status = 'approved', onboarded_at = now()
  from public.accounts a
  where a.id = p.account_id and a.email = admin_email;

  raise notice 'Seed: % made, an approved admin', admin_email;
end;
$$;
