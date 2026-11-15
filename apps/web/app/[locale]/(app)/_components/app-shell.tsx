import { Trans } from '@kit/ui/trans';

import { loadNewestNoticeDate } from '../notices/_lib/server/notices.loader';
import { AppNav } from './app-nav';

/**
 * Phone: each screen, then the bottom nav. Laptop (md and up): the nav as a rail on the left.
 * Awaits nothing, so no screen waits on the Notices dot: its date streams to the nav
 * (React's `use` with a promise from the server). A failed read means no dot.
 */
export function AppShell({ children }: React.PropsWithChildren) {
  const newestNotice = loadNewestNoticeDate().catch(() => null);

  return (
    <div className={'bg-surface text-ink flex min-h-dvh flex-col md:flex-row'}>
      <a
        className={
          'bg-card sr-only z-50 rounded-md px-3 py-2 focus:not-sr-only focus:fixed focus:top-2 focus:left-2'
        }
        href={'#main'}
      >
        <Trans i18nKey={'askMu.nav.skipToContent'} />
      </a>

      <AppNav newestNotice={newestNotice} />

      <main
        className={
          'flex min-w-0 flex-1 flex-col pb-[calc(4.25rem+env(safe-area-inset-bottom))] md:order-last md:pb-0'
        }
        id={'main'}
      >
        {children}
      </main>
    </div>
  );
}
