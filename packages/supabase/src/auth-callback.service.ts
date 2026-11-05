import 'server-only';
import { type AuthError, SupabaseClient } from '@supabase/supabase-js';

import { isSafeRedirectPath } from '@kit/shared/utils';

const ERROR_PATH = '/auth/callback/error';

/**
 * @name exchangeCodeForSession
 * @description Turns the code Google sends back into a session, and returns where to go next.
 */
export async function exchangeCodeForSession(
  client: SupabaseClient,
  request: Request,
  redirectPath: string,
) {
  const searchParams = new URL(request.url).searchParams;
  const authCode = searchParams.get('code');
  const error = searchParams.get('error');
  const next = searchParams.get('next');

  if (authCode) {
    try {
      const { error } = await client.auth.exchangeCodeForSession(authCode);

      if (error) {
        return onError(error.message, error.code);
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);

      return onError(message, (error as AuthError)?.code);
    }
  }

  if (error) {
    return onError(error);
  }

  // Only a path inside this site, or the link could redirect anywhere
  return next && isSafeRedirectPath(next) ? next : redirectPath;
}

function onError(error: string, code?: string) {
  console.error({ error, code, name: 'auth.callback' }, 'Could not sign in');

  const searchParams = new URLSearchParams({ error: getErrorMessage(error) });

  return `${ERROR_PATH}?${searchParams.toString()}`;
}

function getErrorMessage(error: string) {
  // The sign-in started in a different browser from the one finishing it
  if (error.includes('both auth code and code verifier should be non-empty')) {
    return 'auth.errors.codeVerifierMismatch';
  }

  return 'auth.authenticationErrorAlertBody';
}
