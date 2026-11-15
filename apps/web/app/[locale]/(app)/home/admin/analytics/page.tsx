import { Suspense } from 'react';

import { notFound } from 'next/navigation';

import {
  ArrowDown,
  ArrowUp,
  ChevronRight,
  Download,
  Flag,
  ListChecks,
  Lock,
} from 'lucide-react';
import { getFormatter, getLocale, getTranslations } from 'next-intl/server';

import { Link, getPathname } from '@kit/i18n/navigation';
import { Skeleton } from '@kit/ui/skeleton';
import { cn } from '@kit/ui/utils';

import pathsConfig from '~/config/paths.config';
import { isAdmin, loadAskMuProfile } from '~/lib/server/ask-mu-profile';

import { AppPage } from '../../../_components/app-page';
import {
  BADGE_PENDING,
  Banner,
  CARD,
  EmptyState,
  HINT,
  ICON,
  INITIALS,
  LINK,
  LIST,
  ROW,
  ROW_LINK,
  ROW_SUB,
  ROW_TITLE,
  TAGLINE,
  TabNav,
  Waiting,
} from '../../../_components/ui';
import { Trend } from './_components/trend';
import {
  AnalyticsParamsSchema,
  Counts,
  DIMENSIONS,
  RANGES,
  buckets,
  loadAnalytics,
  rate,
} from './_lib/analytics';

const PATH = pathsConfig.app.adminAnalytics;

export const generateMetadata = async () => {
  const t = await getTranslations('askMu.analytics');

  return { title: t('title') };
};

const SECTION_TITLE = 'text-[17px] leading-6 font-semibold';
const COUNT =
  'text-ink-muted shrink-0 text-sm leading-5 font-semibold tabular-nums';

async function AnalyticsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const profile = await loadAskMuProfile();

  if (!isAdmin(profile)) {
    notFound();
  }

  const { days, who } = AnalyticsParamsSchema.parse(await searchParams);
  const t = await getTranslations('askMu');

  const tabs = (
    <TabNav
      label={t('analytics.rangeLabel')}
      tabs={RANGES.map((n) => ({
        key: `analytics-${n}`,
        href: `${PATH}?days=${n}&who=${who}`,
        label: t('analytics.days', { n }),
        current: n === days,
      }))}
    />
  );

  // The range tabs never wait; the report waits in its own <Suspense>, keyed by the range
  // and the group, so a new range shows its tiles waiting
  return (
    <AppPage
      backHref={pathsConfig.app.home}
      tabs={tabs}
      title={t('analytics.title')}
    >
      <Suspense
        fallback={
          <Waiting className={'flex flex-col gap-3.5'}>
            <Skeleton className={'h-[22px] w-4/5'} />
            <div className={'grid grid-cols-2 gap-2.5 md:grid-cols-4'}>
              {[0, 1, 2, 3].map((tile) => (
                <Skeleton className={'h-[92px] rounded-[14px]'} key={tile} />
              ))}
            </div>
            <Skeleton className={'h-[260px] rounded-[14px]'} />
          </Waiting>
        }
        key={`${days}|${who}`}
      >
        <Report days={days} who={who} />
      </Suspense>
    </AppPage>
  );
}

async function Report({
  days,
  who,
}: {
  days: (typeof RANGES)[number];
  who: (typeof DIMENSIONS)[number];
}) {
  const [t, format, locale, data] = await Promise.all([
    getTranslations('askMu'),
    getFormatter(),
    getLocale(),
    loadAnalytics(days),
  ]);

  const percent = (value: number | null) =>
    value === null ? '—' : format.number(value, { style: 'percent' });
  // The number large, its unit small beside it, so a long unit never wraps the tile
  const seconds = (ms: number | null) =>
    ms === null ? (
      '—'
    ) : (
      <>
        {format.number(ms / 1000, { maximumFractionDigits: 1 })}
        <span className={'text-ink-muted text-base font-medium'}>
          {' '}
          {t('analytics.seconds')}
        </span>
      </>
    );
  const shortDay = (day: string) =>
    format.dateTime(new Date(`${day}T00:00:00Z`), {
      day: 'numeric',
      month: 'short',
      timeZone: 'UTC',
    });
  const csv = (table: string, extra = '') =>
    `${getPathname({ href: `${PATH}/csv`, locale })}?table=${table}&days=${days}${extra}`;

  if (data.now.questions === 0) {
    return (
      <EmptyState
        data-test={'analytics-empty'}
        text={t('analytics.emptyText')}
        title={t('analytics.empty', { n: days })}
      />
    );
  }

  /** The change against the range before: counts and time in percent, the rate in points. */
  function Delta({ kind }: { kind: 'questions' | 'rate' | 'people' | 'time' }) {
    const before = data.before;
    const pick = (counts: Counts) =>
      kind === 'rate'
        ? rate(counts)
        : kind === 'time'
          ? counts.median_ms
          : counts[kind];
    const now = pick(data.now);
    const then = before ? pick(before) : null;

    if (now === null || then === null || (kind !== 'rate' && then === 0)) {
      return (
        <p className={'text-ink-muted text-xs leading-4'}>
          {before
            ? t('analytics.noneBefore', { n: days })
            : t('analytics.noPrev')}
        </p>
      );
    }

    const change =
      kind === 'rate'
        ? Math.round((now - then) * 100)
        : Math.round(((now - then) / then) * 100);

    if (change === 0) {
      return (
        <p className={'text-ink-muted text-xs leading-4'}>
          {t('analytics.same', { n: days })}
        </p>
      );
    }

    const good = kind === 'time' ? change < 0 : change > 0;
    const Arrow = change > 0 ? ArrowUp : ArrowDown;

    return (
      <p
        className={cn(
          'flex items-start gap-1 text-xs leading-4',
          good ? 'text-success' : 'text-danger',
        )}
      >
        <Arrow {...ICON} className={'mt-px size-3.5 shrink-0'} />
        <span>
          <b className={'font-semibold'}>
            {kind === 'rate'
              ? t('analytics.points', { n: Math.abs(change) })
              : format.number(Math.abs(change) / 100, { style: 'percent' })}
          </b>{' '}
          {t('analytics.vs', { n: days })}
        </span>
      </p>
    );
  }

  const tile = (
    label: string,
    value: React.ReactNode,
    kind: 'questions' | 'rate' | 'people' | 'time',
  ) => (
    <div
      className={`${CARD} flex min-w-0 flex-col gap-1 px-3.5 py-3`}
      data-test={`analytics-${kind}`}
    >
      <p className={'text-ink-muted text-[13px] leading-[18px] font-medium'}>
        {label}
      </p>
      <p className={'text-[28px] leading-[34px] font-semibold'}>{value}</p>
      <Delta kind={kind} />
    </div>
  );

  const head = (title: string, table: string, extra = '') => (
    <div className={'flex items-center justify-between gap-3'}>
      <h2 className={SECTION_TITLE}>{title}</h2>
      <a
        className={`${LINK} shrink-0`}
        data-test={`analytics-csv-${table}`}
        download
        href={csv(table, extra)}
      >
        <Download {...ICON} className={'size-4'} />
        {t('analytics.csv')}
      </a>
    </div>
  );

  // The trend: steps of a round number, four of them reaching the busiest bar
  const bars = buckets(data.days);
  const busiest = Math.max(
    1,
    ...bars.map((b) => b.answered + b.missed + b.other),
  );
  const step =
    [1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000, 2000, 5000].find(
      (s) => s * 4 >= busiest,
    ) ?? Math.ceil(busiest / 4);

  const groupName = (key: string) => {
    if (key === 'smaller') return t('analytics.smaller');
    if (who === 'role') {
      return key === 'unapproved'
        ? t('analytics.unapproved')
        : t(`roles.${key}` as never);
    }
    if (who === 'department') {
      return key === 'none'
        ? t('analytics.noDepartment')
        : t(`departments.${key}` as never);
    }
    const [department = '', batch = ''] = key.split(' ');

    return `${department.toUpperCase()} ${format.number(Number(batch))}`;
  };

  const groups = data.groups.filter((group) => group.dimension === who);
  const audience = data.audience;

  return (
    <>
      <p className={TAGLINE}>{t('analytics.description')}</p>

      <div className={'grid grid-cols-2 gap-2.5 md:grid-cols-4'}>
        {tile(
          t('analytics.questions'),
          format.number(data.now.questions),
          'questions',
        )}
        {tile(t('analytics.rate'), percent(rate(data.now)), 'rate')}
        {tile(t('analytics.people'), format.number(data.now.people), 'people')}
        {tile(t('analytics.median'), seconds(data.now.median_ms), 'time')}
      </div>

      <p className={HINT}>{t('analytics.rateNote')}</p>

      <section
        className={`${CARD} flex flex-col gap-2.5 p-3.5`}
        data-test={'analytics-trend'}
      >
        {head(
          days === 90 ? t('analytics.trendWeek') : t('analytics.trend'),
          'trend',
        )}

        <div
          className={
            'text-ink-muted flex flex-wrap gap-x-3.5 gap-y-1 text-xs leading-4 font-medium'
          }
        >
          {(
            [
              ['bg-chart-yes', t('analytics.answered')],
              ['bg-chart-no', t('analytics.missed')],
              ['bg-chart-other', t('analytics.other')],
            ] as const
          ).map(([color, label]) => (
            <span className={'inline-flex items-center gap-1.5'} key={label}>
              <i aria-hidden className={`${color} size-2.5 rounded-[3px]`} />
              {label}
            </span>
          ))}
        </div>

        {/* A new range starts from its latest bar */}
        <Trend
          key={days}
          axis={[shortDay(bars[0]!.day), shortDay(bars.at(-1)!.day)]}
          bars={bars.map((bar) => ({
            ...bar,
            label: t(bar.week ? 'analytics.tipWeek' : 'analytics.tip', {
              day: shortDay(bar.day),
              n: bar.answered + bar.missed + bar.other,
              answered: bar.answered,
            }),
          }))}
          ticks={[4, 2, 0].map((k) => format.number(step * k))}
          top={step * 4}
        />
      </section>

      <section className={'flex flex-col gap-2'} data-test={'analytics-misses'}>
        {head(t('analytics.misses'), 'misses')}
        <p className={HINT}>{t('analytics.missesHint')}</p>

        {data.misses.length === 0 && data.down === 0 ? (
          <p className={HINT}>{t('analytics.noMisses')}</p>
        ) : (
          <div className={LIST}>
            {data.misses.map((miss) => (
              <Link
                className={ROW_LINK}
                href={pathsConfig.app.adminQuestions}
                key={miss.topic ?? ''}
              >
                <div className={'min-w-0 flex-1'}>
                  <p className={ROW_TITLE}>
                    {miss.topic
                      ? t(`topics.${miss.topic}` as never)
                      : t('analytics.noTopic')}
                  </p>
                  <p className={ROW_SUB}>
                    {[
                      miss.unsure
                        ? t('analytics.unsure', { n: miss.unsure })
                        : null,
                      miss.not_yet
                        ? t('analytics.notYet', { n: miss.not_yet })
                        : null,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </p>
                </div>
                <span className={COUNT}>
                  {format.number(miss.unsure + miss.not_yet)}
                </span>
                <ChevronRight
                  {...ICON}
                  className={'text-ink-muted size-4 shrink-0'}
                />
              </Link>
            ))}

            {data.down > 0 ? (
              <Link className={ROW_LINK} href={pathsConfig.app.adminSources}>
                <div className={'min-w-0 flex-1'}>
                  <p className={ROW_TITLE}>{t('analytics.down')}</p>
                  <p className={ROW_SUB}>{t('analytics.downSub')}</p>
                </div>
                <span className={COUNT}>{format.number(data.down)}</span>
                <ChevronRight
                  {...ICON}
                  className={'text-ink-muted size-4 shrink-0'}
                />
              </Link>
            ) : null}
          </div>
        )}
      </section>

      <section
        className={`${CARD} flex flex-col gap-2.5 p-3.5`}
        data-test={'analytics-who'}
      >
        {head(t('analytics.who'), 'who', `&who=${who}`)}

        {audience === null ? (
          <Banner
            data-test={'analytics-few'}
            icon={<Lock {...ICON} />}
            tone={'info'}
          >
            {t('analytics.few', { n: data.accounts })}
          </Banner>
        ) : (
          <>
            <div
              aria-label={t('analytics.split', {
                guests: audience.guest.questions,
                signedIn: audience.signed_in.questions,
              })}
              className={'flex h-2 gap-0.5'}
              role={'img'}
            >
              {audience.guest.questions ? (
                <i
                  className={'bg-chart-guest block rounded-full'}
                  style={{ flexGrow: audience.guest.questions }}
                />
              ) : null}
              {audience.signed_in.questions ? (
                <i
                  className={'bg-chart-yes block rounded-full'}
                  style={{ flexGrow: audience.signed_in.questions }}
                />
              ) : null}
            </div>

            <dl className={'flex flex-col gap-1.5'}>
              {(
                [
                  ['bg-chart-guest', t('analytics.guests'), audience.guest],
                  ['bg-chart-yes', t('analytics.signedIn'), audience.signed_in],
                ] as const
              ).map(([color, label, counts]) => (
                <div
                  className={'flex justify-between gap-3 text-sm leading-5'}
                  key={label}
                >
                  <dt
                    className={'inline-flex items-center gap-1.5 font-semibold'}
                  >
                    <i
                      aria-hidden
                      className={`${color} size-2.5 rounded-[3px]`}
                    />
                    {label}
                  </dt>
                  <dd className={'text-ink-muted text-right tabular-nums'}>
                    {t('analytics.questionsCount', { n: counts.questions })} ·{' '}
                    {t('analytics.peopleCount', { n: counts.people })}
                  </dd>
                </div>
              ))}
            </dl>

            <nav
              aria-label={t('analytics.who')}
              className={'border-line flex gap-1 border-b'}
            >
              {DIMENSIONS.map((dimension) => (
                <Link
                  aria-current={dimension === who ? 'page' : undefined}
                  className={cn(
                    'flex min-h-11 items-center border-b-2 px-3 text-sm leading-5 font-semibold whitespace-nowrap',
                    dimension === who
                      ? 'border-stamp text-ink'
                      : 'text-ink-muted border-transparent',
                  )}
                  data-test={`analytics-who-${dimension}`}
                  href={`${PATH}?days=${days}&who=${dimension}`}
                  key={dimension}
                  scroll={false}
                >
                  {t(`analytics.dimensions.${dimension}`)}
                </Link>
              ))}
            </nav>

            {groups.length === 0 ? (
              <p className={HINT}>
                {audience.signed_in.questions > 0
                  ? t('analytics.allSmall')
                  : t('analytics.noGroups')}
              </p>
            ) : (
              <table className={'w-full border-collapse text-sm leading-5'}>
                <thead>
                  <tr className={'text-ink-muted text-xs leading-4'}>
                    <th
                      className={'py-1 text-left font-semibold'}
                      scope={'col'}
                    >
                      {t('analytics.group')}
                    </th>
                    <th
                      className={'py-1 pl-4 text-right font-semibold'}
                      scope={'col'}
                    >
                      {t('analytics.questions')}
                    </th>
                    <th
                      className={'py-1 pl-4 text-right font-semibold'}
                      scope={'col'}
                    >
                      {t('analytics.answered')}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {groups.map((group) => (
                    <tr
                      className={'border-line border-t'}
                      data-test={'analytics-group'}
                      key={group.key}
                    >
                      <th
                        className={cn(
                          'py-2.5 text-left',
                          group.key === 'smaller'
                            ? 'text-ink-muted font-normal'
                            : 'font-semibold',
                        )}
                        scope={'row'}
                      >
                        {groupName(group.key)}
                      </th>
                      <td className={'py-2.5 pl-4 text-right tabular-nums'}>
                        {format.number(group.questions)}
                      </td>
                      <td className={'py-2.5 pl-4 text-right tabular-nums'}>
                        {percent(rate(group))}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}

            <p className={HINT}>{t('analytics.smallerHint')}</p>
          </>
        )}
      </section>

      <section
        className={'flex flex-col gap-2'}
        data-test={'analytics-knowledge'}
      >
        {head(t('analytics.knowledge'), 'rows')}

        {data.rows.length > 0 ? (
          <div className={LIST}>
            {data.rows.map((row) => (
              <div className={ROW} key={row.key}>
                <p className={`${ROW_TITLE} min-w-0 flex-1 wrap-anywhere`}>
                  {(locale === 'bn' ? row.title_bn : row.title_en) ??
                    row.title_en ??
                    row.title_bn ??
                    row.key}
                </p>
                <span className={COUNT}>
                  {t('analytics.used', { n: row.answers })}
                </span>
              </div>
            ))}
          </div>
        ) : (
          <p className={HINT}>{t('analytics.noRows')}</p>
        )}

        <div className={LIST}>
          {(
            [
              [
                pathsConfig.app.adminQuestions,
                Flag,
                t('analytics.reports'),
                data.reports_open,
                'reports',
              ],
              [
                pathsConfig.app.review,
                ListChecks,
                t('analytics.drafts'),
                data.drafts,
                'drafts',
              ],
            ] as const
          ).map(([href, Icon, label, count, test]) => (
            <Link
              className={ROW_LINK}
              data-test={`analytics-${test}`}
              href={href}
              key={test}
            >
              <span aria-hidden className={INITIALS}>
                <Icon {...ICON} className={'size-5'} />
              </span>
              <span className={`${ROW_TITLE} min-w-0 flex-1`}>{label}</span>
              {count > 0 ? (
                <span className={BADGE_PENDING}>{format.number(count)}</span>
              ) : null}
              <ChevronRight
                {...ICON}
                className={'text-ink-muted size-4 shrink-0'}
              />
            </Link>
          ))}
        </div>
      </section>

      <p className={HINT}>{t('analytics.foot')}</p>
    </>
  );
}

export default AnalyticsPage;
