'use client';

import { useCallback } from 'react';

import type { z } from 'zod';

import { useSignInWithEmailPassword } from '@kit/supabase/hooks/use-sign-in-with-email-password';

import type { PasswordSignInSchema } from '../schemas/password-sign-in.schema';
import { AuthErrorAlert } from './auth-error-alert';
import { PasswordSignInForm } from './password-sign-in-form';

export function PasswordSignInContainer({
  onSignIn,
}: {
  onSignIn: () => unknown;
}) {
  const signInMutation = useSignInWithEmailPassword();

  const onSubmit = useCallback(
    async (credentials: z.output<typeof PasswordSignInSchema>) => {
      try {
        await signInMutation.mutateAsync(credentials);

        onSignIn();
      } catch {
        // wrong credentials: the alert below shows the error
      }
    },
    [onSignIn, signInMutation],
  );

  return (
    <>
      <AuthErrorAlert error={signInMutation.error} />

      <div>
        <PasswordSignInForm
          onSubmit={onSubmit}
          loading={signInMutation.isPending}
          redirecting={signInMutation.isSuccess}
        />
      </div>
    </>
  );
}
