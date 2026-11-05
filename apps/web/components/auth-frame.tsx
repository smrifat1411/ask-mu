import Link from 'next/link';

import { Trans } from '@kit/ui/trans';

import { AppLogo } from '~/components/app-logo';
import pathsConfig from '~/config/paths.config';

export function AuthFrame({ children }: React.PropsWithChildren) {
  return (
    <div
      className={
        'bg-brand flex min-h-dvh flex-col items-center justify-center gap-6 px-4 py-10'
      }
    >
      <AppLogo
        className={'text-brand-foreground text-2xl'}
        href={pathsConfig.app.notices}
      />

      <div
        className={
          'bg-card text-card-foreground flex w-full max-w-sm flex-col gap-y-5 rounded-2xl p-6 sm:p-8'
        }
      >
        {children}
      </div>

      <Link
        className={
          'text-brand-muted hover:text-brand-foreground text-sm underline-offset-4 hover:underline'
        }
        href={pathsConfig.app.notices}
      >
        <Trans i18nKey={'askMu.nav.continueAsGuest'} />
      </Link>
    </div>
  );
}
