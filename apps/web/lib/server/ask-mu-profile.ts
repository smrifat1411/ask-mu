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
  const user = await requireUser(client);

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

/** Answers waiting for a reviewer: drafts, and approved ones whose source changed */
export async function countContentToReview(office: string | null) {
  let query = getSupabaseServerClient()
    .from('content')
    .select('key', { count: 'exact', head: true })
    .is('rejected_at', null)
    .or('last_reviewed_at.is.null,needs_review.is.true');

  if (office !== null) {
    query = query.eq('office', office);
  }

  const { count } = await query;

  return count ?? 0;
}

/**
 * Automatic approval: whether it is on, who turned it on and when, and how many approved
 * answers no person has read. The database shows it to admins and office staff only.
 */
export const loadAutoApprove = cache(async () => {
  const { data, error } = await getSupabaseServerClient().rpc(
    'ask_mu_auto_approve_state',
  );

  if (error) {
    throw error;
  }

  return (
    data[0] ?? { is_on: false, by_name: null, since: null, approved_count: 0 }
  );
});

export const loadUnverifiedNotices = cache(async () => {
  const { data, error } = await getSupabaseServerClient().rpc(
    'ask_mu_unverified_notices',
  );

  if (error) {
    throw error;
  }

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

type Profile = Awaited<ReturnType<typeof loadAskMuProfile>>;

export function isAdmin(profile: Profile) {
  return profile.status === 'approved' && profile.role === 'admin';
}

/**
 * Decides what to show only. ask_mu_can_review_content enforces the real rule.
 */
export function canReviewContent(profile: Profile) {
  return (
    isAdmin(profile) ||
    (profile.status === 'approved' &&
      profile.role === 'staff' &&
      Boolean(profile.office))
  );
}

/**
 * Decides what to show only. ask_mu_can_verify_notice enforces the real rule.
 */
export function canVerifyNotices(profile: Profile) {
  return (
    profile.status === 'approved' &&
    ['teacher', 'staff', 'admin'].includes(profile.role)
  );
}

/**
 * The database raises ask_mu_* codes on purpose, and the client translates them.
 * Anything else stays on the server, so internal details never reach the page.
 */
export function toActionError(error: { message: string; code?: string }) {
  if (error.message.startsWith('ask_mu_')) {
    return new Error(error.message);
  }

  // Not the details: Postgres puts the failing row there, which can hold a Student ID
  console.error({ code: error.code, message: error.message });

  return new Error('ask_mu_unknown');
}
