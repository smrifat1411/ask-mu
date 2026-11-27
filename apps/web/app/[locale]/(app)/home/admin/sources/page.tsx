import { Suspense } from 'react';

import Link from 'next/link';
import { notFound } from 'next/navigation';

import {
  Bell,
  Check,
  Clock,
  FileSearch,
  Globe,
  Hourglass,
  Pause,
  Plus,
  RefreshCw,
  Send,
  TriangleAlert,
  Users,
} from 'lucide-react';
import { getFormatter, getTranslations } from 'next-intl/server';

import { getSupabaseServerClient } from '@kit/supabase/server-client';
import { cn } from '@kit/ui/utils';

import pathsConfig from '~/config/paths.config';
import { isAdmin, loadAskMuProfile } from '~/lib/server/ask-mu-profile';

import { AppPage } from '../../../_components/app-page';
import {
  BADGE_PENDING,
  BADGE_QUIET,
  BADGE_SUCCESS,
  BADGE_UNVERIFIED,
  BUTTON_PRIMARY,
  CARD,
  EYEBROW,
  HINT,
  ICON,
  INITIALS,
  LIST,
  ROW,
  ROW_SUB,
  ROW_TITLE,
  RowsSkeleton,
  SMALL,
  Waiting,
  WarnBanner,
} from '../../../_components/ui';
import {
  MonitorRules,
  RefreshWhilePending,
  RestoreButton,
  SourceActions,
  type SourceSetup,
  TestAlertButton,
} from '../_components/source-controls';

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
  const client = getSupabaseServerClient();
  const [t, format, health, alerts] = await Promise.all([
    getTranslations('askMu'),
    getFormatter(),
    client.rpc('ask_mu_source_health'),
    client.rpc('ask_mu_alert_state').maybeSingle(),
  ]);

  if (health.error) {
    throw health.error;
  }

  if (alerts.error) {
    throw alerts.error;
  }

  const now = new Date();
  const time = (value: string | null) =>
    value
      ? format.dateTime(new Date(value), {
          dateStyle: 'medium',
          timeStyle: 'short',
        })
      : t('admin.never');

  const nextRun = (value: string) => {
    const at = new Date(value);
    const ms = at.getTime() - now.getTime();

    if (ms < 20_000) {
      return t('admin.soon');
    }

    return ms < 90 * 60_000
      ? `${format.dateTime(at, { timeStyle: 'short' })} (${format.relativeTime(at, now)})`
      : time(value);
  };

  // Every source a collector reads: the page check, listings and connected channels
  const collected = health.data.filter(
    (source) =>
      !source.archived_at &&
      !source.forwarded &&
      (source.every_minutes || source.kind === 'telegram'),
  );
  const archived = health.data.filter((source) => source.archived_at);
  const forwarded = health.data.filter((source) => source.forwarded);
  const alert = alerts.data;
  const pending =
    collected.some((source) => source.fetch_state) ||
    Boolean(alert?.test_state);

  return (
    <>
      <RefreshWhilePending pending={pending} />

      <div className={'flex items-center justify-between gap-3'}>
        <h2 className={EYEBROW}>{t('admin.collected')}</h2>

        <Link
          className={cn(BUTTON_PRIMARY, SMALL)}
          data-test={'add-source'}
          href={pathsConfig.app.adminSourcesNew}
        >
          <Plus {...ICON} className={'size-5'} />
          {t('admin.addSource')}
        </Link>
      </div>

      <div className={'grid items-start gap-3 lg:grid-cols-2'}>
        {collected.map((source) => {
          const role: SourceSetup['role'] = source.page_check
            ? 'pages'
            : source.kind === 'telegram'
              ? 'telegram'
              : 'listing';
          const kinds = (source.kinds ?? []) as SourceSetup['kinds'];
          const what =
            role === 'pages'
              ? t('admin.sourceWhat.pages')
              : role === 'telegram'
                ? t('admin.postsFrom', { channel: source.channel ?? '' })
                : source.reader === 'feed' || source.reader === 'selectors'
                  ? t('admin.sourceWhat.other', {
                      host: new URL(source.url ?? '').hostname,
                      reader: t(`admin.readerShort.${source.reader}`),
                    })
                  : kinds.length === 3
                    ? t('admin.sourceWhat.website')
                    : kinds
                        .map((kind) => t(`admin.kindNames.${kind}`))
                        .join(', ');
          // A channel that has never been read: the bot is not set up or not in it yet
          const waiting = role === 'telegram' && !source.last_success_at;
          const every = source.every_minutes ?? 0;
          const state = source.fetch_state as 'asked' | 'running' | null;
          const failing =
            source.last_failure_at !== null &&
            (source.last_success_at === null ||
              source.last_failure_at > source.last_success_at);

          const badge = !source.is_active ? (
            <span className={BADGE_QUIET}>
              <Pause {...ICON} className={'size-3.5'} />
              {t('admin.paused')}
            </span>
          ) : waiting ? (
            <span className={BADGE_QUIET}>
              <Hourglass {...ICON} className={'size-3.5'} />
              {t('admin.waitingBot')}
            </span>
          ) : state ? (
            <span className={BADGE_PENDING}>
              {state === 'asked' ? (
                <Hourglass {...ICON} className={'size-3.5'} />
              ) : (
                <RefreshCw {...ICON} className={'size-3.5'} />
              )}
              {t(state === 'asked' ? 'admin.asked' : 'admin.fetching')}
            </span>
          ) : source.behind ? (
            <span className={BADGE_UNVERIFIED}>
              <Clock {...ICON} className={'size-3.5'} />
              {t('admin.behind')}
            </span>
          ) : (
            <span className={BADGE_SUCCESS}>
              <Check {...ICON} className={'size-3.5'} />
              {t('admin.healthy')}
            </span>
          );

          const facts: [string, string][] = [
            [t('admin.lastSuccess'), time(source.last_success_at)],
            ...(role === 'telegram'
              ? []
              : [
                  [
                    t('admin.nextRun'),
                    source.next_run_at ? nextRun(source.next_run_at) : '—',
                  ] as [string, string],
                ]),
            [
              t('admin.items'),
              t(role === 'pages' ? 'admin.pageCount' : 'admin.noticeCount', {
                count: source.item_count,
              }),
            ],
          ];

          const setup: SourceSetup = {
            id: source.id,
            name: source.name,
            role,
            trust: source.trust as SourceSetup['trust'],
            department: source.department,
            kinds,
            every: source.every_minutes,
            delay: source.delay_seconds,
            pages: source.pages_per_run,
            active: source.is_active,
            items: Number(source.item_count),
            address: role === 'telegram' ? source.channel : source.url,
            reader: source.reader as SourceSetup['reader'],
            selectors: source.selectors as SourceSetup['selectors'],
          };

          if (source.last_failure_at && !failing) {
            facts.push([t('admin.lastFailure'), time(source.last_failure_at)]);
          }

          return (
            <section
              className={cn(CARD, 'flex flex-col gap-3 p-4')}
              data-state={source.is_active ? (state ?? 'idle') : 'paused'}
              data-test={'source-card'}
              key={source.id}
            >
              <div className={'flex items-start gap-3'}>
                <span aria-hidden className={INITIALS}>
                  {role === 'pages' ? (
                    <FileSearch {...ICON} className={'size-5'} />
                  ) : role === 'telegram' ? (
                    <Send {...ICON} className={'size-5'} />
                  ) : (
                    <Globe {...ICON} className={'size-5'} />
                  )}
                </span>

                <div className={'min-w-0 flex-1'}>
                  <h3 className={ROW_TITLE}>{source.name}</h3>

                  <p className={ROW_SUB}>
                    {[
                      what,
                      !source.is_active
                        ? t('admin.paused')
                        : role === 'telegram'
                          ? t('admin.readsAsTheyCome')
                          : t('admin.every', { n: every }),
                      source.trust === 'unverified'
                        ? t('admin.trustUnverified')
                        : null,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </p>
                </div>

                {badge}
              </div>

              <dl
                className={
                  'm-0 grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1.5 text-sm leading-[22px]'
                }
              >
                {facts.map(([label, value]) => (
                  <div className={'contents'} key={label}>
                    <dt className={'text-ink-muted'}>{label}</dt>
                    <dd
                      className={
                        'm-0 text-right font-semibold wrap-anywhere tabular-nums'
                      }
                    >
                      {value}
                    </dd>
                  </div>
                ))}
              </dl>

              {failing ? (
                <WarnBanner data-test={'source-failing'}>
                  <b className={'font-semibold'}>
                    {source.last_success_at
                      ? t('admin.failing', {
                          date: time(source.last_success_at),
                        })
                      : t('admin.failingNever')}
                  </b>

                  <span
                    className={'block text-[13px] leading-[18px] wrap-anywhere'}
                  >
                    {source.last_error}
                  </span>
                </WarnBanner>
              ) : null}

              {waiting && source.is_active ? (
                <p className={HINT}>{t('admin.waitingBotLine')}</p>
              ) : null}

              {source.is_active ? null : (
                <p className={HINT}>
                  {source.paused_by && source.paused_at
                    ? t('admin.pausedLine', {
                        name: source.paused_by,
                        date: time(source.paused_at),
                      })
                    : t('admin.pausedLineNoName')}{' '}
                  {t('admin.resumeHint')}
                </p>
              )}

              <SourceActions
                setup={setup}
                state={state}
                wait={source.fetch_wait_seconds}
              />
            </section>
          );
        })}
      </div>

      {archived.length ? (
        <details className={'group'} data-test={'archived-sources'}>
          <summary className={cn(EYEBROW, 'cursor-pointer')}>
            {t('admin.archived')} ({archived.length})
          </summary>

          <ul className={cn(LIST, 'mt-2')}>
            {archived.map((source) => (
              <li className={ROW} data-test={'archived-row'} key={source.id}>
                <span aria-hidden className={INITIALS}>
                  {source.kind === 'telegram' ? (
                    <Send {...ICON} className={'size-5'} />
                  ) : (
                    <Globe {...ICON} className={'size-5'} />
                  )}
                </span>

                <div className={'min-w-0 flex-1'}>
                  <h3 className={ROW_TITLE}>{source.name}</h3>
                  <p className={ROW_SUB}>
                    {source.archived_by
                      ? t('admin.archivedLine', {
                          name: source.archived_by,
                          date: time(source.archived_at),
                        })
                      : t('admin.archivedLineNoName', {
                          date: time(source.archived_at),
                        })}{' '}
                    · {t('admin.noticeCount', { count: source.item_count })}
                  </p>
                </div>

                <RestoreButton id={source.id} />
              </li>
            ))}
          </ul>
        </details>
      ) : null}

      <h2 className={EYEBROW}>{t('admin.alerts')}</h2>

      <section
        className={cn(CARD, 'flex flex-col gap-3 p-4')}
        data-state={alert?.ready ? 'ready' : 'off'}
        data-test={'alerts-card'}
      >
        <div className={'flex items-start gap-3'}>
          <span aria-hidden className={INITIALS}>
            <Bell {...ICON} className={'size-5'} />
          </span>

          <div className={'min-w-0 flex-1'}>
            <h3 className={ROW_TITLE}>{t('admin.alertsTitle')}</h3>
            <p className={ROW_SUB}>
              {t('admin.alertsSub', { n: alert?.monitor_every_minutes ?? 5 })}
            </p>
          </div>

          {alert?.ready ? (
            <span className={BADGE_SUCCESS}>
              <Check {...ICON} className={'size-3.5'} />
              {t('admin.alertsOn')}
            </span>
          ) : (
            <span className={BADGE_QUIET}>
              <TriangleAlert {...ICON} className={'size-3.5'} />
              {t('admin.alertsOff')}
            </span>
          )}
        </div>

        {alert?.ready ? (
          <>
            <p className={HINT}>
              {t('admin.alertsOnText', { n: alert.alert_after_failures })}
            </p>

            <dl
              className={
                'm-0 grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 text-sm leading-[22px]'
              }
            >
              <dt className={'text-ink-muted'}>{t('admin.lastTest')}</dt>
              <dd
                className={'m-0 text-right font-semibold wrap-anywhere'}
                data-test={'last-test'}
              >
                {!alert.test_sent_at
                  ? t('admin.testNone')
                  : alert.test_error
                    ? t('admin.testFailedAt', {
                        date: time(alert.test_sent_at),
                        error: alert.test_error,
                      })
                    : t('admin.testSentAt', { date: time(alert.test_sent_at) })}
              </dd>
            </dl>
          </>
        ) : (
          <WarnBanner>{t('admin.alertsOffText')}</WarnBanner>
        )}

        <TestAlertButton
          failed={Boolean(alert?.test_error)}
          ready={Boolean(alert?.ready)}
          state={alert?.test_state === 'asked' ? 'asked' : null}
          wait={alert?.test_wait_seconds ?? 0}
        >
          {alert ? (
            <MonitorRules
              rules={{
                every: alert.monitor_every_minutes,
                after: alert.alert_after_failures,
                backup: alert.backup_late_hours,
              }}
            />
          ) : null}
        </TestAlertButton>
      </section>

      <h2 className={EYEBROW}>{t('admin.forwarded')}</h2>

      <p className={HINT}>{t('admin.forwardedHint')}</p>

      <ul className={LIST}>
        {forwarded.map((source) => (
          <li className={ROW} data-test={'source-row'} key={source.id}>
            <span aria-hidden className={INITIALS}>
              <Users {...ICON} className={'size-5'} />
            </span>

            <div className={'min-w-0 flex-1'}>
              <h3 className={ROW_TITLE}>{source.name}</h3>
              <p className={ROW_SUB}>
                {t('admin.noticeCount', { count: source.item_count })}
              </p>
            </div>
          </li>
        ))}
      </ul>
    </>
  );
}

export default SourcesPage;
