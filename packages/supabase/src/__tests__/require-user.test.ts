import type { SupabaseClient } from '@supabase/supabase-js';

import { describe, expect, it, vi } from 'vitest';

import { requireUser } from '../require-user';

function createFakeClient(options: {
  claims?: Record<string, unknown> | null;
  claimsError?: { message: string } | null;
}) {
  const getClaims = vi.fn().mockResolvedValue({
    data: options.claims ? { claims: options.claims } : null,
    error: options.claimsError ?? null,
  });

  return { auth: { getClaims } } as unknown as SupabaseClient;
}

const validClaims = { sub: 'user-1', email: 'user@test.dev' };

describe('requireUser', () => {
  it('redirects to the default sign-in path without a session', async () => {
    const result = await requireUser(createFakeClient({ claims: null }));

    expect(result.data).toBeNull();
    expect(result).toMatchObject({ redirectTo: '/auth/sign-in' });
  });

  it('honours a custom signInPath', async () => {
    const result = await requireUser(createFakeClient({ claims: null }), {
      signInPath: '/login',
    });

    expect(result).toMatchObject({ redirectTo: '/login' });
  });

  it('keeps the page the user wanted', async () => {
    const result = await requireUser(createFakeClient({ claims: null }), {
      next: '/home',
    });

    expect(result).toMatchObject({ redirectTo: '/auth/sign-in?next=/home' });
  });

  it('treats a claims error as signed out', async () => {
    const result = await requireUser(
      createFakeClient({
        claims: validClaims,
        claimsError: { message: 'boom' },
      }),
    );

    expect(result.data).toBeNull();
  });

  it('maps claims into JWTUserData', async () => {
    const result = await requireUser(createFakeClient({ claims: validClaims }));

    expect(result).toEqual({
      error: null,
      data: { id: 'user-1', email: 'user@test.dev' },
    });
  });
});
