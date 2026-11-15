import { Suspense } from 'react';

import { notFound } from 'next/navigation';

import { Check, Clock, Globe, Pause, Send, Users } from 'lucide-react';
import { getFormatter, getTranslations } from 'next-intl/server';

import { getSupabaseServerClient } from '@kit/supabase/server-client';

import pathsConfig from '~/config/paths.config';
import { isAdmin, loadAskMuProfile } from '~/lib/server/ask-mu-profile';

import { AppPage } from '../../../_components/app-page';
import {
  BADGE_QUIET,
  BADGE_SUCCESS,
  BADGE_UNVERIFIED,
  ICON,
  INITIALS,
  LIST,
  ROW,
  ROW_SUB,
  ROW_TITLE,
  RowsSkeleton,
  Waiting,
} from '../../../_components/ui';
import { SourcesBehind } from '../../../notices/_components/sources-behind';

export const generateMetadata = async () => {
  const t = await getTranslations('askMu.admin');

  return { title: t('sources') };
};

async function SourcesPage() {
  const profile = await loadAskMuProfile();

  if (!isAdmin(profile)) {
    notFound();
  }

  const t = await getTranslations('askMu');

  return (
    <AppPage
      backHref={pathsConfig.app.home}
      description={t('admin.sourcesDescription')}
      title={t('admin.sources')}
    >
      <Suspense
        fallback={
          <Waiting>
            <RowsSkeleton lead />
          </Waiting>
        }
      >
        <Sources />
      </Suspense>
    </AppPage>
  );
}

async function Sources() {
  const [t, format, { data, error }] = await Promise.all([
    getTranslations('askMu'),
    getFormatter(),
    getSupabaseServerClient().rpc('ask_mu_source_health'),
  ]);

  if (error) {
    throw error;
  }

  const time = (value: string | null) =>
    value
      ? format.dateTime(new Date(value), {
          dateStyle: 'medium',
          timeStyle: 'short',
        })
      : t('admin.never');

  return (
    <>
      <ul className={LIST}>
        {data.map((source) => {
          const Icon = source.forwarded
            ? Users
            : source.kind === 'website'
              ? Globe
              : Send;

          const sub = [
            source.forwarded ? t('admin.forwarded') : null,
            t('admin.itemCount', { count: source.item_count }),
            source.forwarded
              ? null
              : `${t('admin.lastSuccess')} ${time(source.last_success_at)}`,
          ]
            .filter(Boolean)
            .join(' · ');

          return (
            <li className={ROW} data-test={'source-row'} key={source.id}>
              <span aria-hidden className={INITIALS}>
                <Icon {...ICON} className={'size-5'} />
              </span>

              <div className={'min-w-0 flex-1'}>
                <h2 className={ROW_TITLE}>{source.name}</h2>

                <p className={ROW_SUB}>{sub}</p>

                {source.last_error ? (
                  <p
                    className={
                      'text-stamp-ink text-[13px] leading-[18px] wrap-anywhere'
                    }
                  >
                    {t('admin.lastFailure')} {time(source.last_failure_at)}:{' '}
                    {source.last_error}
                  </p>
                ) : null}
              </div>

              {source.forwarded ? null : source.behind ? (
                <span className={BADGE_UNVERIFIED}>
                  <Clock {...ICON} className={'size-3.5'} />
                  {t('admin.behind')}
                </span>
              ) : source.is_active ? (
                <span className={BADGE_SUCCESS}>
                  <Check {...ICON} className={'size-3.5'} />
                  {t('admin.healthy')}
                </span>
              ) : (
                <span className={BADGE_QUIET}>
                  <Pause {...ICON} className={'size-3.5'} />
                  {t('admin.inactive')}
                </span>
              )}
            </li>
          );
        })}
      </ul>

      <SourcesBehind />
    </>
  );
}

export default SourcesPage;
