'use client';

import dynamic from 'next/dynamic';
import Link from 'next/link';

import { PersonalAccountDropdown } from '@kit/accounts/personal-account-dropdown';
import { useSignOut } from '@kit/supabase/hooks/use-sign-out';
import { JWTUserData } from '@kit/supabase/types';
import { Button } from '@kit/ui/button';
import { Trans } from '@kit/ui/trans';

import featuresFlagConfig from '~/config/feature-flags.config';
import pathsConfig from '~/config/paths.config';

const ModeToggle = dynamic(
  () => import('@kit/ui/mode-toggle').then((mod) => mod.ModeToggle),
  { ssr: false },
);

const paths = { home: pathsConfig.app.home };

const features = { enableThemeToggle: featuresFlagConfig.enableThemeToggle };

export function AccountMenu({ user }: { user: JWTUserData | null }) {
  const signOut = useSignOut();

  if (user) {
    return (
      <PersonalAccountDropdown
        features={features}
        paths={paths}
        showProfileName={false}
        signOutRequested={() => signOut.mutateAsync()}
        user={user}
      />
    );
  }

  return (
    <div className={'flex items-center gap-2'}>
      {features.enableThemeToggle ? (
        <ModeToggle
          className={'text-brand-foreground hover:bg-white/10 hover:text-white'}
        />
      ) : null}

      <Button
        nativeButton={false}
        render={<Link href={pathsConfig.auth.signIn} />}
        size={'sm'}
        variant={'secondary'}
      >
        <Trans i18nKey={'auth.signIn'} />
      </Button>
    </div>
  );
}
