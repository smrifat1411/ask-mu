/*
 * Ask MU: remove what the starter kit left in the database
 *
 * Teams, billing, notifications, one-time codes, MFA, super admin and the config table.
 * The app uses none of them. Every drop below names its target and uses no cascade, so
 * anything still depending on it stops this migration instead of disappearing quietly.
 */

-- Ask MU's own helpers stop depending on the kit first. A person's account id is their
-- user id, and admin comes from the Ask MU role only.
create or replace function public.ask_mu_my_role ()
returns public.ask_mu_role
language sql
stable
security definer
set search_path = ''
as $$
  select p.role
  from public.ask_mu_profiles p
  where p.account_id = (select auth.uid())
    and p.status = 'approved';
$$;

create or replace function public.ask_mu_is_staff ()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(public.ask_mu_my_role() in ('teacher', 'staff', 'admin'), false);
$$;

create or replace function public.ask_mu_is_admin ()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(public.ask_mu_my_role() = 'admin', false);
$$;

create or replace function public.ask_mu_create_profile ()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.ask_mu_profiles (account_id)
    values (new.id)
    on conflict (account_id) do nothing;
  return new;
end;
$$;

-- One account per person, created when they first sign in
create or replace function public.ask_mu_create_account ()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.accounts (id, primary_owner_user_id, name, picture_url, email)
  values (
    new.id,
    new.id,
    coalesce(new.raw_user_meta_data ->> 'name', split_part(new.email, '@', 1), ''),
    new.raw_user_meta_data ->> 'avatar_url',
    new.email
  );
  return new;
end;
$$;

create or replace function public.ask_mu_sync_account_email ()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.accounts set email = new.email where id = new.id;
  return new;
end;
$$;

-- Only the database calls these two, as triggers
revoke all on function public.ask_mu_create_account () from public, anon, authenticated;
revoke all on function public.ask_mu_sync_account_email () from public, anon, authenticated;

drop trigger on_auth_user_created on auth.users;
drop trigger on_auth_user_updated on auth.users;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.ask_mu_create_account ();

create trigger on_auth_user_updated
  after update of email on auth.users
  for each row execute function public.ask_mu_sync_account_email ();

-- The accounts policies are rewritten before anything they used goes. A person sees and
-- changes only their own row. Staff screens reach names through definer functions.
drop policy accounts_read on public.accounts;
drop policy accounts_self_update on public.accounts;
drop policy delete_team_account on public.accounts;
drop policy restrict_mfa_accounts on public.accounts;
drop policy super_admins_access_accounts on public.accounts;

create policy accounts_read on public.accounts
  for select to authenticated
  using ((select auth.uid()) = id);

create policy accounts_self_update on public.accounts
  for update to authenticated
  using ((select auth.uid()) = id)
  with check ((select auth.uid()) = id);

-- A column grant replaces the kit's trigger: the display name is all a person may change
revoke all on public.accounts from anon, authenticated;
grant select on public.accounts to authenticated;
grant update (name) on public.accounts to authenticated;

-- Profile pictures now come from Google, so nothing uploads to this bucket
drop policy account_image on storage.objects;
do $$
begin
  -- Storage refuses direct deletes unless this is set for the transaction
  perform set_config('storage.allow_delete_query', 'true', true);
  delete from storage.objects where bucket_id = 'account_image';
  delete from storage.buckets where id = 'account_image';
end;
$$;

drop view public.user_account_workspace;
drop view public.user_accounts;

-- Policies go before the functions they call, and functions before the tables they return
do $$
declare
  target record;
begin
  for target in
    select tablename, policyname
    from pg_policies
    where schemaname = 'public'
      and tablename = any (array[
        'accounts_memberships', 'billing_customers', 'config', 'invitations', 'nonces',
        'notifications', 'order_items', 'orders', 'role_permissions', 'roles',
        'subscription_items', 'subscriptions'
      ])
  loop
    execute format('drop policy %I on public.%I', target.policyname, target.tablename);
  end loop;
end;
$$;

do $$
declare
  target regprocedure;
begin
  for target in
    select p.oid::regprocedure
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname = any (array[
        'accept_invitation', 'add_invitations_to_account', 'can_action_account_member',
        'create_invitation', 'create_nonce', 'create_team_account',
        'get_account_invitations', 'get_account_members', 'get_config', 'get_nonce_status',
        'get_upper_system_role', 'has_active_subscription', 'has_more_elevated_role',
        'has_permission', 'has_role_on_account', 'has_same_role_hierarchy_level', 'is_aal2',
        'is_account_owner', 'is_account_team_member', 'is_mfa_compliant', 'is_set',
        'is_super_admin', 'is_team_member', 'revoke_nonce', 'team_account_workspace',
        'transfer_team_account_ownership', 'upsert_order', 'upsert_subscription',
        'verify_nonce'
      ])
  loop
    execute format('drop function %s', target);
  end loop;
end;
$$;

drop table
  public.order_items,
  public.orders,
  public.subscription_items,
  public.subscriptions,
  public.billing_customers,
  public.invitations,
  public.notifications,
  public.accounts_memberships,
  public.role_permissions,
  public.roles,
  public.nonces,
  public.config;

drop type public.app_permissions;
drop type public.billing_provider;
drop type public.invitation;
drop type public.notification_channel;
drop type public.notification_type;
drop type public.payment_status;
drop type public.subscription_item_type;
drop type public.subscription_status;

drop trigger protect_account_fields on public.accounts;
drop trigger set_slug_from_account_name on public.accounts;
drop trigger update_slug_from_account_name on public.accounts;
drop trigger accounts_set_user_tracking on public.accounts;

alter table public.accounts
  drop constraint accounts_slug_null_if_personal_account_true,
  drop column slug,
  drop column is_personal_account,
  drop column public_data,
  drop column created_by,
  drop column updated_by;

drop function public.trigger_set_user_tracking ();

drop function kit.check_team_account ();
drop function kit.cleanup_expired_nonces (integer, boolean, boolean);
drop function kit.get_storage_filename_as_uuid (text);
drop function kit.handle_update_user_email ();
drop function kit.prevent_account_owner_membership_delete ();
drop function kit.prevent_memberships_update ();
drop function kit.protect_account_fields ();
drop function kit.set_slug_from_account_name ();
drop function kit.setup_new_user ();
drop function kit.slugify (text);
drop function kit.update_notification_dismissed_status ();
drop extension unaccent;
drop schema kit;

-- Only the kit's one-time codes used this, for clearing old ones
drop extension pg_cron;
