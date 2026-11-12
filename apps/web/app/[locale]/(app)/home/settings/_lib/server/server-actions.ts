'use server';

import { createClient } from '@supabase/supabase-js';

import { authActionClient } from '@kit/next/safe-action';
import { getSupabaseClientKeys } from '@kit/supabase/get-supabase-client-keys';
import { getSupabaseServerClient } from '@kit/supabase/server-client';

import authConfig from '~/config/auth.config';

import { ChangePasswordSchema } from '../password.schema';

/**
 * The kit's "Update password", with the current password asked first. Production's sign-in
 * service requires it too (for a direct API call with a stolen session), but the local CLI
 * cannot be set to, so the app checks it the same way everywhere: a sign-in on a client
 * that keeps no session.
 */
export const changePasswordAction = authActionClient
  .inputSchema(ChangePasswordSchema)
  .action(async ({ parsedInput: data, ctx: { user } }) => {
    if (!authConfig.providers.password || !user.email) {
      throw new Error('ask_mu_not_allowed');
    }

    const { url, publicKey } = getSupabaseClientKeys();

    const check = createClient(url, publicKey, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false,
      },
    });

    const signIn = await check.auth.signInWithPassword({
      email: user.email,
      password: data.current,
    });

    if (signIn.error) {
      throw new Error(
        signIn.error.code === 'invalid_credentials'
          ? 'ask_mu_wrong_password'
          : 'ask_mu_unknown',
      );
    }

    // Ends the check's own session only; the one in the browser stays
    await check.auth.signOut({ scope: 'local' });

    const { error } = await getSupabaseServerClient().auth.updateUser({
      password: data.password,
      current_password: data.current,
    });

    if (error) {
      if (error.code === 'same_password' || error.code === 'weak_password') {
        throw new Error(`ask_mu_${error.code}`);
      }

      console.error({
        name: 'account.password',
        status: error.status,
        code: error.code,
      });

      throw new Error('ask_mu_unknown');
    }
  });
