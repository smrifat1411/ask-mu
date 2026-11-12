import Link from 'next/link';

import { Trans } from '@kit/ui/trans';

import { AppLogo } from '~/components/app-logo';
import pathsConfig from '~/config/paths.config';

export function AuthFrame({ children }: React.PropsWithChildren) {
  return (
    <div
      className={
        'bg-brand-band flex min-h-dvh flex-col items-center justify-center gap-6 px-4 py-10'
      }
    >
      <AppLogo
        className={'text-on-band text-2xl'}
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
          'text-on-band-muted hover:text-on-band text-sm underline-offset-4 hover:underline'
        }
        href={pathsConfig.app.notices}
      >
        <Trans i18nKey={'askMu.nav.continueAsGuest'} />
      </Link>
    </div>
  );
}
