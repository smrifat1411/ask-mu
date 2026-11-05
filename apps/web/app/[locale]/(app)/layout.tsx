import { requireUser } from '@kit/supabase/require-user';
import { getSupabaseServerClient } from '@kit/supabase/server-client';
import { Trans } from '@kit/ui/trans';

import { AppHeader } from './_components/app-header';
import { BottomNav } from './_components/app-nav';

export const dynamic = 'force-dynamic';

async function AppLayout({ children }: React.PropsWithChildren) {
  const client = getSupabaseServerClient();
  const user = await requireUser(client, { verifyMfa: false });

  return (
    <div className={'flex min-h-dvh flex-col'}>
      <a
        className={
          'bg-card sr-only z-50 rounded-md px-3 py-2 focus:not-sr-only focus:fixed focus:top-2 focus:left-2'
        }
        href={'#main'}
      >
        <Trans i18nKey={'askMu.nav.skipToContent'} />
      </a>

      <AppHeader user={user.data ?? null} />

      <main
        className={
          'flex flex-1 flex-col pb-[calc(4rem+env(safe-area-inset-bottom))] md:pb-0'
        }
        id={'main'}
      >
        {children}
      </main>

      <BottomNav />
    </div>
  );
}

export default AppLayout;
