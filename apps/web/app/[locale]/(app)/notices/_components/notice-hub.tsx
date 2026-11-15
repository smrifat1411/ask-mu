import { Suspense } from 'react';

import { useTranslations } from 'next-intl';

import { cn } from '@kit/ui/utils';

import { AppBar } from '../../_components/app-bar';
import { PageMotion } from '../../_components/page-motion';
import { TAGLINE } from '../../_components/ui';
import { NoticeFilters, noticesHref } from '../_lib/notice-filters';
import {
  NoticeDetail as Notice,
  loadNotice,
  loadNotices,
} from '../_lib/server/notices.loader';
import { NoticeDetail } from './notice-detail';
import { NoticeFeed, NoticeFeedSkeleton } from './notice-feed';
import { NoticeFilterSheet, NoticeSearch } from './notice-filters';
import { SourcesBehind } from './sources-behind';

/**
 * The Notice Hub. A phone shows the list, or one notice on its own page. From lg the two
 * sit side by side: the list keeps its filters, and the list page opens its first notice.
 * NOTE: a phone's list page renders that first notice too, hidden; two small queries.
 * `waiting` is the list's `loading.tsx`: the same hub with its reads absent.
 */
export function NoticeHub({
  filters,
  notice,
  waiting,
}: {
  filters: NoticeFilters;
  notice?: Notice;
  waiting?: boolean;
}) {
  const t = useTranslations('askMu.notices');

  return (
    <PageMotion>
      <AppBar
        backBelowLaptop
        backHref={notice ? noticesHref(filters) : undefined}
        title={t('title')}
      >
        <NoticeFilterSheet
          className={notice ? 'hidden lg:grid' : undefined}
          filters={filters}
        />
      </AppBar>

      <div className={'lg:grid lg:grid-cols-2 lg:items-start'}>
        <div
          className={cn(
            'mx-auto flex w-full max-w-[760px] flex-col gap-3.5 p-4 md:px-8 md:py-6 lg:max-w-none lg:px-6 lg:py-5',
            notice && 'hidden lg:flex',
          )}
        >
          <p className={TAGLINE}>{t('tagline')}</p>

          {waiting ? null : (
            <Suspense fallback={null}>
              <SourcesBehind />
            </Suspense>
          )}

          <NoticeSearch filters={filters} />

          {waiting ? (
            <NoticeFeedSkeleton />
          ) : (
            <Suspense
              fallback={<NoticeFeedSkeleton />}
              key={JSON.stringify(filters)}
            >
              <NoticeFeed filters={filters} openId={notice?.id} />
            </Suspense>
          )}
        </div>

        <div
          className={cn(
            'lg:border-line lg:sticky lg:top-14 lg:h-[calc(100dvh-3.5rem)] lg:overflow-y-auto lg:border-l',
            !notice && 'hidden lg:block',
          )}
        >
          {notice ? (
            <NoticeDetail notice={notice} />
          ) : waiting ? null : (
            <Suspense fallback={null}>
              <FirstNotice filters={filters} />
            </Suspense>
          )}
        </div>
      </div>
    </PageMotion>
  );
}

async function FirstNotice({ filters }: { filters: NoticeFilters }) {
  const { notices } = await loadNotices(filters);
  const notice = notices[0] ? await loadNotice(notices[0].id) : null;

  return notice ? <NoticeDetail notice={notice} /> : null;
}
