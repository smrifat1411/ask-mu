import 'server-only';
import { redirect } from 'next/navigation';

import { createSafeActionClient } from 'next-safe-action';

import { requireUser } from '@kit/supabase/require-user';
import { getSupabaseServerClient } from '@kit/supabase/server-client';

const baseClient = createSafeActionClient({
  handleServerError: (error) => error.message,
});

/**
 * @name authActionClient
 * @description Safe action client for authenticated actions. Adds user context.
 */
export const authActionClient = baseClient.use(async ({ next }) => {
  const auth = await requireUser(getSupabaseServerClient());

  if (!auth.data) {
    redirect(auth.redirectTo);
  }

  return next({ ctx: { user: auth.data } });
});
