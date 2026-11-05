import Link from 'next/link';

import { Paperclip } from 'lucide-react';
import { getFormatter, getTranslations } from 'next-intl/server';

import { Skeleton } from '@kit/ui/skeleton';
import { Trans } from '@kit/ui/trans';
import { cn } from '@kit/ui/utils';

import pathsConfig from '~/config/paths.config';

import { NoticeFilters, PAGE_SIZE, noticesHref } from '../_lib/notice-filters';
import { NoticeListItem, loadNotices } from '../_lib/server/notices.loader';
import { TrustLabel } from './trust-label';

const RECENT_DAYS = 7;
const DAY_MS = 86_400_000;

export async function NoticeFeed({ filters }: { filters: NoticeFilters }) {
  const [{ notices, total }, format, t] = await Promise.all([
    loadNotices(filters),
    getFormatter(),
    getTranslations('askMu.notices'),
  ]);

  if (notices.length === 0) {
    return (
      <div
        className={'flex flex-col items-start gap-2 py-8'}
        data-test={'notice-empty'}
      >
        <p className={'text-lg font-semibold'}>
          <Trans i18nKey={'askMu.notices.empty'} />
        </p>

        <Link
          className={'text-sm underline underline-offset-4'}
          href={pathsConfig.app.notices}
        >
          <Trans i18nKey={'askMu.notices.clearAll'} />
        </Link>
      </div>
    );
  }

  // Sorted newest first, so a month is always one unbroken run
  const months = new Map<string, NoticeListItem[]>();

  for (const notice of notices) {
    const month = notice.published_at
      ? format.dateTime(new Date(notice.published_at), {
          month: 'long',
          year: 'numeric',
        })
      : t('undated');

    months.set(month, [...(months.get(month) ?? []), notice]);
  }

  const pages = Math.ceil(total / PAGE_SIZE);

  return (
    <div className={'flex flex-col gap-6'}>
      <p className={'text-muted-foreground text-sm'} data-test={'notice-count'}>
        <Trans i18nKey={'askMu.notices.count'} values={{ count: total }} />
      </p>

      {[...months].map(([month, items]) => (
        <section className={'flex flex-col gap-2'} key={month}>
          <h2 className={'text-sm font-semibold'}>{month}</h2>

          <ul className={'bg-card divide-y rounded-2xl'}>
            {items.map((notice) => (
              <NoticeRow key={notice.id} notice={notice} />
            ))}
          </ul>
        </section>
      ))}

      {pages > 1 ? (
        <nav
          aria-label={t('pagination')}
          className={'flex items-center justify-between gap-4 text-sm'}
        >
          <PageLink
            filters={filters}
            label={'newer'}
            page={filters.page - 1}
            pages={pages}
          />

          <span className={'text-muted-foreground'}>
            <Trans
              i18nKey={'askMu.notices.pageOf'}
              values={{ page: filters.page, pages }}
            />
          </span>

          <PageLink
            filters={filters}
            label={'older'}
            page={filters.page + 1}
            pages={pages}
          />
        </nav>
      ) : null}
    </div>
  );
}

async function NoticeRow({ notice }: { notice: NoticeListItem }) {
  const format = await getFormatter();
  const date = notice.published_at ? new Date(notice.published_at) : null;
  const recent = date && Date.now() - date.getTime() < RECENT_DAYS * DAY_MS;

  return (
    <li>
      <Link
        className={
          'hover:bg-accent group grid grid-cols-[2.75rem_1fr] gap-x-3 px-3 py-4 first:rounded-t-2xl last:rounded-b-2xl sm:gap-x-4 sm:px-4'
        }
        data-test={'notice-row'}
        href={`${pathsConfig.app.notices}/${notice.id}`}
      >
        {date ? (
          <time
            className={'flex flex-col items-center'}
            dateTime={date.toISOString()}
          >
            <span
              className={cn(
                'text-4xl leading-none font-bold font-stretch-condensed tabular-nums',
                recent ? 'text-stamp' : 'text-primary',
              )}
            >
              {format.dateTime(date, { day: '2-digit' })}
            </span>

            <span className={'text-muted-foreground mt-1 text-xs'}>
              {format.dateTime(date, { weekday: 'short' })}
            </span>
          </time>
        ) : (
          <span />
        )}

        <div className={'flex min-w-0 flex-col gap-1.5'}>
          <h3 className={'leading-snug font-semibold group-hover:underline'}>
            {notice.title}
          </h3>

          {notice.body ? (
            <p className={'text-muted-foreground line-clamp-2 text-sm'}>
              {notice.body}
            </p>
          ) : null}

          <div className={'flex flex-wrap items-center gap-2'}>
            <TrustLabel trust={notice.trust} />

            <span className={'text-muted-foreground text-xs'}>
              <Trans i18nKey={`askMu.notices.categories.${notice.category}`} />
            </span>

            {notice.department ? (
              <span className={'text-muted-foreground text-xs'}>
                {notice.department.toUpperCase()}
                {notice.batch ? ` ${notice.batch}` : ''}
              </span>
            ) : null}

            {notice.attachment_url ? (
              <span
                className={
                  'text-muted-foreground inline-flex items-center gap-1 text-xs'
                }
              >
                <Paperclip aria-hidden className={'size-3'} />

                <Trans i18nKey={'askMu.notices.hasFile'} />
              </span>
            ) : null}
          </div>
        </div>
      </Link>
    </li>
  );
}

function PageLink({
  filters,
  label,
  page,
  pages,
}: {
  filters: NoticeFilters;
  label: 'newer' | 'older';
  page: number;
  pages: number;
}) {
  if (page < 1 || page > pages) {
    return <span />;
  }

  return (
    <Link
      className={'font-medium underline-offset-4 hover:underline'}
      data-test={`notice-page-${label}`}
      href={noticesHref(filters, { page })}
    >
      <Trans i18nKey={`askMu.notices.${label}`} />
    </Link>
  );
}

export function NoticeFeedSkeleton() {
  return (
    <div className={'flex flex-col gap-2'}>
      <Skeleton className={'h-4 w-24'} />

      <div className={'bg-card flex flex-col gap-6 rounded-2xl p-4'}>
        {[0, 1, 2, 3, 4].map((row) => (
          <div className={'grid grid-cols-[2.75rem_1fr] gap-x-4'} key={row}>
            <Skeleton className={'h-10 w-10'} />

            <div className={'flex flex-col gap-2'}>
              <Skeleton className={'h-4 w-4/5'} />
              <Skeleton className={'h-3 w-full'} />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
