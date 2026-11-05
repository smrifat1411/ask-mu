import 'server-only';
import { cache } from 'react';

import { requireUser } from '@kit/supabase/require-user';
import { getSupabaseServerClient } from '@kit/supabase/server-client';

import { requireUserInServerComponent } from '~/lib/server/require-user-in-server-component';

export const loadAskMuProfile = cache(async () => {
  const user = await requireUserInServerComponent();

  const { data, error } = await getSupabaseServerClient()
    .from('ask_mu_profiles')
    .select('*')
    .eq('account_id', user.id)
    .single();

  if (error) {
    throw error;
  }

  return data;
});

/**
 * For pages guests can open: null instead of a redirect to sign in.
 */
export const loadOptionalProfile = cache(async () => {
  const client = getSupabaseServerClient();
  const user = await requireUser(client, { verifyMfa: false });

  if (!user.data) {
    return null;
  }

  const { data } = await client
    .from('ask_mu_profiles')
    .select('*')
    .eq('account_id', user.data.id)
    .maybeSingle();

  return data;
});

export const loadPendingReviews = cache(async () => {
  const { data, error } = await getSupabaseServerClient().rpc(
    'ask_mu_pending_reviews',
  );

  if (error) {
    throw error;
  }

  return data;
});

/**
 * Decides what to show only. The database enforces the real rule in
 * ask_mu_can_review, whatever this says.
 */
export function canReview(
  profile: Awaited<ReturnType<typeof loadAskMuProfile>>,
) {
  return (
    profile.status === 'approved' &&
    ['class_rep', 'teacher', 'admin'].includes(profile.role)
  );
}

/**
 * Decides what to show only. ask_mu_add_notice enforces the real rule.
 */
export function canPostNotice(
  profile: Awaited<ReturnType<typeof loadAskMuProfile>>,
) {
  return (
    profile.status === 'approved' &&
    ['class_rep', 'teacher', 'staff', 'admin'].includes(profile.role)
  );
}

/**
 * The database raises ask_mu_* codes on purpose, and the client translates them.
 * Anything else stays on the server, so internal details never reach the page.
 */
export function toActionError(error: { message: string }) {
  if (error.message.startsWith('ask_mu_')) {
    return new Error(error.message);
  }

  console.error(error);

  return new Error('ask_mu_unknown');
}
