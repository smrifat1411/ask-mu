/*
 * Ask MU: account enums (Batch 2)
 * Kept apart from the next migration because a new enum value cannot be used
 * in the same transaction that adds it.
 */
alter type public.ask_mu_role add value if not exists 'driver';
alter type public.ask_mu_profile_status add value if not exists 'suspended';

-- The eight departments listed on metrouni.edu.bd. Labels live in the translation files.
create type public.ask_mu_department as enum ('cse', 'eee', 'swe', 'ds', 'bba', 'eco', 'eng', 'law');
