import { JWTUserData } from '@kit/supabase/types';

import { AppLogo } from '~/components/app-logo';
import pathsConfig from '~/config/paths.config';

import { AccountMenu } from './account-menu';
import { TopNav } from './app-nav';

export function AppHeader({ user }: { user: JWTUserData | null }) {
  return (
    <header className={'bg-brand text-brand-foreground sticky top-0 z-30'}>
      <div className={'mx-auto flex h-14 max-w-3xl items-center gap-8 px-4'}>
        <AppLogo
          className={'text-brand-foreground'}
          href={pathsConfig.app.notices}
        />

        <TopNav />

        <div className={'ml-auto'}>
          <AccountMenu user={user} />
        </div>
      </div>
    </header>
  );
}
