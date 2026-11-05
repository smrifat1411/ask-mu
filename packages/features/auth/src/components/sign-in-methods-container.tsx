'use client';

import { useCallback } from 'react';

import { useRouter } from 'next/navigation';

import type { Provider } from '@supabase/supabase-js';

import { If } from '@kit/ui/if';
import { Separator } from '@kit/ui/separator';
import { Trans } from '@kit/ui/trans';

import { OauthProviders } from './oauth-providers';
import { PasswordSignInContainer } from './password-sign-in-container';

export function SignInMethodsContainer(props: {
  paths: {
    callback: string;
    returnPath: string;
  };

  providers: {
    password: boolean;
    oAuth: Provider[];
  };
}) {
  const router = useRouter();

  const onSignIn = useCallback(() => {
    router.replace(props.paths.returnPath || '/home');
  }, [props.paths.returnPath, router]);

  return (
    <>
      <If condition={props.providers.password}>
        <PasswordSignInContainer onSignIn={onSignIn} />

        <div className="relative">
          <div className="absolute inset-0 flex items-center">
            <Separator />
          </div>

          <div className="relative flex justify-center text-xs">
            <span className="bg-card text-muted-foreground px-2">
              <Trans i18nKey="auth.orContinueWith" />
            </span>
          </div>
        </div>
      </If>

      <OauthProviders
        enabledProviders={props.providers.oAuth}
        paths={props.paths}
      />
    </>
  );
}
