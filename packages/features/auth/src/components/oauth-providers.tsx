'use client';

import type { Provider } from '@supabase/supabase-js';

import { useSignInWithProvider } from '@kit/supabase/hooks/use-sign-in-with-provider';
import { If } from '@kit/ui/if';
import { LoadingOverlay } from '@kit/ui/loading-overlay';
import { Trans } from '@kit/ui/trans';

import { AuthErrorAlert } from './auth-error-alert';
import { AuthProviderButton } from './auth-provider-button';

/**
 * Sign-in and sign-up are the same step here: the first Google sign-in creates the
 * account, because `enable_signup` is on, and onboarding then asks for the Student ID.
 */
export function OauthProviders(props: {
  enabledProviders: Provider[];
  paths: {
    callback: string;
    returnPath: string;
  };
}) {
  const signIn = useSignInWithProvider();

  return (
    <>
      <If condition={signIn.isPending}>
        <LoadingOverlay />
      </If>

      <div className={'flex w-full flex-col space-y-3'}>
        {props.enabledProviders.map((provider) => (
          <AuthProviderButton
            key={provider}
            providerId={provider}
            onClick={() => {
              const next = new URLSearchParams({
                next: props.paths.returnPath,
              });
              const redirectTo = `${window.location.origin}${props.paths.callback}?${next}`;

              signIn.mutate({ provider, options: { redirectTo } });
            }}
          >
            <Trans
              i18nKey={'auth.signInWithProvider'}
              values={{ provider: getProviderName(provider) }}
            />
          </AuthProviderButton>
        ))}

        <AuthErrorAlert error={signIn.error} />
      </div>
    </>
  );
}

function getProviderName(providerId: string) {
  return providerId.slice(0, 1).toUpperCase() + providerId.slice(1);
}
