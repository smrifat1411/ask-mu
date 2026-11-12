import { Trans } from '@kit/ui/trans';

import { AppNav } from './_components/app-nav';

export const dynamic = 'force-dynamic';

/** Phone: each screen, then the bottom nav. Laptop (md and up): the nav as a rail on the left. */
function AppLayout({ children }: React.PropsWithChildren) {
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

      <AppNav />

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

export default AppLayout;
