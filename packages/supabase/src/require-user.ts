import type { SupabaseClient } from '@supabase/supabase-js';

import { JWTUserData } from './types';

type SuccessResult = {
  error: null;
  data: JWTUserData;
};

type AuthenticationErrorResult = {
  error: AuthenticationError;
  data: null;
  redirectTo: string;
};

// Default that matches apps/web/config/paths.config.ts
const DEFAULT_SIGN_IN_PATH = '/auth/sign-in';

/**
 * @name requireUser
 * @description Require a session to be present in the request
 * @param client
 * @param options
 * @param options.next
 * @param options.signInPath - Override the default sign-in redirect path.
 */
export async function requireUser(
  client: SupabaseClient,
  options?: {
    next?: string;
    signInPath?: string;
  },
): Promise<SuccessResult | AuthenticationErrorResult> {
  const { data, error } = await client.auth.getClaims();

  if (!data?.claims || error) {
    return {
      data: null,
      error: new AuthenticationError(),
      redirectTo: getRedirectTo(
        options?.signInPath ?? DEFAULT_SIGN_IN_PATH,
        options?.next,
      ),
    };
  }

  return {
    error: null,
    data: {
      email: data.claims.email,
      id: data.claims.sub,
    },
  };
}

class AuthenticationError extends Error {
  constructor() {
    super(`Authentication required`);
  }
}

function getRedirectTo(path: string, next?: string) {
  return path + (next ? `?next=${next}` : '');
}
