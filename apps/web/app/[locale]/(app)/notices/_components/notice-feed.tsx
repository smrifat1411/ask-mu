import { Paperclip } from 'lucide-react';
import { getFormatter, getTranslations } from 'next-intl/server';

import { Link } from '@kit/i18n/navigation';
import { Skeleton } from '@kit/ui/skeleton';

import pathsConfig from '~/config/paths.config';

import {
  EYEBROW,
  EmptyState,
  HINT,
  ICON,
  LINK,
  QuietBadge,
  Waiting,
} from '../../_components/ui';
import {
  NoticeFilters,
  PAGE_SIZE,
  noticeHref,
  noticesHref,
  parseNoticeFilters,
} from '../_lib/notice-filters';
import { NoticeListItem, loadNotices } from '../_lib/server/notices.loader';
import { KeepInView } from './keep-in-view';
import { TrustLabel } from './trust-label';

/**
 * The list column. `openId` is the notice open beside it on a laptop: given on a notice's
 * own page, and the first notice on the list page.
 */
export async function NoticeFeed({
  filters,
  openId,
}: {
  filters: NoticeFilters;
  openId?: string;
}) {
  const [{ notices, total }, format, t] = await Promise.all([
    loadNotices(filters),
    getFormatter(),
    getTranslations('askMu.notices'),
  ]);

  if (notices.length === 0) {
    return (
      <EmptyState data-test={'notice-empty'} title={t('empty')}>
        <Link className={LINK} href={pathsConfig.app.notices}>
          {t('clearAll')}
        </Link>
      </EmptyState>
    );
  }

  // Real notices span years and the date block shows day and month only, so the month
  // and year head each run. Sorted newest first, so a month is one unbroken run.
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
  const open = openId ?? notices[0]?.id;

  return (
    <>
      <p className={HINT} data-test={'notice-count'}>
        {t('count', { count: total })}
      </p>

      {[...months].map(([month, items]) => (
        <section className={'flex flex-col gap-2'} key={month}>
          <h2 className={EYEBROW} data-test={'notice-month'}>
            {month}
          </h2>

          <ul className={'flex flex-col gap-3'}>
            {items.map((notice) => (
              <li key={notice.id}>
                <NoticeCard
                  current={notice.id === openId}
                  filters={filters}
                  notice={notice}
                  open={notice.id === open}
                />
              </li>
            ))}
          </ul>
        </section>
      ))}

      {pages > 1 ? (
        <nav
          aria-label={t('pagination')}
          className={'flex items-center justify-between gap-4'}
        >
          <PageLink
            filters={filters}
            label={'newer'}
            page={filters.page - 1}
            pages={pages}
            text={t('newer')}
          />

          <span className={HINT}>
            {t('pageOf', { page: filters.page, pages })}
          </span>

          <PageLink
            filters={filters}
            label={'older'}
            page={filters.page + 1}
            pages={pages}
            text={t('older')}
          />
        </nav>
      ) : null}
    </>
  );
}

/** A notice in a list; Review shows the same card over its Mark Official button. */
export async function NoticeCard({
  notice,
  filters = parseNoticeFilters({}),
  open = false,
  current = false,
}: {
  notice: NoticeListItem;
  filters?: NoticeFilters;
  open?: boolean;
  current?: boolean;
}) {
  const [format, t] = await Promise.all([
    getFormatter(),
    getTranslations('askMu.notices'),
  ]);

  const date = notice.published_at ? new Date(notice.published_at) : null;

  return (
    <Link
      aria-current={current ? 'page' : undefined}
      className={
        'border-line bg-surface-raised active:bg-brand-soft lg:data-open:border-brand grid grid-cols-[48px_1fr] gap-3 rounded-[14px] border px-4 py-3.5 lg:data-open:shadow-[inset_0_0_0_1px_var(--brand)]'
      }
      data-open={open ? '' : undefined}
      data-test={'notice-row'}
      href={noticeHref(notice.id, filters)}
    >
      {current ? <KeepInView /> : null}

      <span
        className={
          'border-line flex flex-col items-center border-r pt-0.5 pr-3'
        }
      >
        {date ? (
          <>
            <time className={'sr-only'} dateTime={date.toISOString()}>
              {format.dateTime(date, { dateStyle: 'long' })}
            </time>

            <b
              aria-hidden
              className={
                'text-stamp text-2xl leading-[26px] font-bold tabular-nums'
              }
            >
              {format.dateTime(date, { day: '2-digit' })}
            </b>

            <span
              aria-hidden
              className={
                'text-ink-muted text-[11px] leading-[14px] font-semibold tracking-[0.04em] uppercase'
              }
            >
              {format.dateTime(date, { month: 'short' })}
            </span>
          </>
        ) : (
          <span className={'text-ink-muted text-[11px] leading-[14px]'}>
            {t('undated')}
          </span>
        )}
      </span>

      <span className={'flex min-w-0 flex-col gap-1.5'}>
        <h3 className={'text-base leading-6 font-semibold wrap-anywhere'}>
          {notice.title}
        </h3>

        <span
          className={
            'text-ink-muted flex flex-wrap items-center gap-1.5 text-xs leading-4 font-medium'
          }
        >
          <TrustLabel trust={notice.trust} />

          <QuietBadge>{t(`categories.${notice.category}`)}</QuietBadge>

          {notice.attachment_url ? (
            <>
              <Paperclip {...ICON} className={'size-4'} />
              <span className={'sr-only'}>{t('hasFile')}</span>
            </>
          ) : null}

          <span>{audience(t, notice)}</span>
        </span>
      </span>
    </Link>
  );
}

type Translate = (
  key: string,
  values?: Record<string, string | number>,
) => string;

/** Who a notice is for: "CSE, batch 58" on a card; the notice itself names the department. */
export function audience(
  t: Translate,
  notice: Pick<NoticeListItem, 'department' | 'batch'>,
  departmentName?: string,
) {
  const department = notice.department
    ? (departmentName ?? notice.department.toUpperCase())
    : null;

  const batch = notice.batch ? Number(notice.batch) : null;

  if (department && batch) {
    return t('audience', { department, batch });
  }

  if (department) {
    return department;
  }

  return batch ? t('audienceBatch', { batch }) : t('forEveryone');
}

function PageLink({
  filters,
  label,
  page,
  pages,
  text,
}: {
  filters: NoticeFilters;
  label: 'newer' | 'older';
  page: number;
  pages: number;
  text: string;
}) {
  if (page < 1 || page > pages) {
    return <span />;
  }

  return (
    <Link
      className={`${LINK} min-h-11 text-sm`}
      data-test={`notice-page-${label}`}
      href={noticesHref(filters, { page })}
    >
      {text}
    </Link>
  );
}

export function NoticeFeedSkeleton() {
  return (
    <Waiting className={'flex flex-col gap-3'}>
      <Skeleton className={'h-4 w-24'} />

      {[0, 1, 2, 3].map((row) => (
        <div
          className={
            'border-line bg-surface-raised grid grid-cols-[48px_1fr] gap-3 rounded-[14px] border px-4 py-3.5'
          }
          key={row}
        >
          <Skeleton className={'h-11 w-9'} />

          <div className={'flex flex-col gap-2'}>
            <Skeleton className={'h-4 w-4/5'} />
            <Skeleton className={'h-3 w-1/2'} />
          </div>
        </div>
      ))}
    </Waiting>
  );
}
