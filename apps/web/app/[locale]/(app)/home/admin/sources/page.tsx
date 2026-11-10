import { notFound } from 'next/navigation';

import { getTranslations } from 'next-intl/server';

import { getSupabaseServerClient } from '@kit/supabase/server-client';
import { Badge } from '@kit/ui/badge';

import { isAdmin, loadAskMuProfile } from '~/lib/server/ask-mu-profile';

import { AppPage } from '../../../_components/app-page';

export const generateMetadata = async () => {
  const t = await getTranslations('askMu.admin');

  return { title: t('sources') };
};

function formatTime(value: string | null) {
  return value
    ? new Intl.DateTimeFormat('en-GB', {
        dateStyle: 'medium',
        timeStyle: 'short',
        timeZone: 'Asia/Dhaka',
      }).format(new Date(value))
    : null;
}

async function SourcesPage() {
  const profile = await loadAskMuProfile();

  if (!isAdmin(profile)) {
    notFound();
  }

  const t = await getTranslations('askMu');
  const { data, error } = await getSupabaseServerClient().rpc(
    'ask_mu_source_health',
  );

  if (error) {
    throw error;
  }

  return (
    <AppPage
      description={t('admin.sourcesDescription')}
      title={t('admin.sources')}
    >
      <ul className={'flex flex-col gap-3'}>
        {data.map((source) => (
          <li
            className={
              'bg-card flex flex-col gap-2 rounded-2xl border p-4 text-sm'
            }
            data-test={'source-row'}
            key={source.id}
          >
            <div className={'flex flex-wrap items-center gap-2'}>
              <span className={'font-medium'}>{source.name}</span>

              {source.forwarded ? (
                <Badge variant={'outline'}>{t('admin.forwarded')}</Badge>
              ) : source.behind ? (
                <Badge data-test={'source-behind'} variant={'destructive'}>
                  {t('admin.behind')}
                </Badge>
              ) : source.is_active ? (
                <Badge variant={'secondary'}>{t('admin.healthy')}</Badge>
              ) : (
                <Badge variant={'outline'}>{t('admin.inactive')}</Badge>
              )}
            </div>

            <dl className={'text-muted-foreground grid gap-1 sm:grid-cols-3'}>
              <div>
                <dt className={'text-xs'}>{t('admin.items')}</dt>
                <dd className={'text-foreground'}>{source.item_count}</dd>
              </div>

              {source.forwarded ? null : (
                <>
                  <div>
                    <dt className={'text-xs'}>{t('admin.lastSuccess')}</dt>
                    <dd className={'text-foreground'}>
                      {formatTime(source.last_success_at) ?? t('admin.never')}
                    </dd>
                  </div>

                  <div>
                    <dt className={'text-xs'}>{t('admin.lastFailure')}</dt>
                    <dd className={'text-foreground'}>
                      {formatTime(source.last_failure_at) ?? t('admin.never')}
                    </dd>
                  </div>
                </>
              )}
            </dl>

            {source.last_error ? (
              <p className={'text-destructive break-words'}>
                {source.last_error}
              </p>
            ) : null}
          </li>
        ))}
      </ul>
    </AppPage>
  );
}

export default SourcesPage;
