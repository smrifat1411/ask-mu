import { Suspense } from 'react';

import Form from 'next/form';
import { notFound } from 'next/navigation';

import { ChevronRight, Download, ListFilter } from 'lucide-react';
import { getFormatter, getLocale, getTranslations } from 'next-intl/server';

import { Link, getPathname } from '@kit/i18n/navigation';
import { getSupabaseServerClient } from '@kit/supabase/server-client';
import { Skeleton } from '@kit/ui/skeleton';
import { cn } from '@kit/ui/utils';

import pathsConfig from '~/config/paths.config';
import { Json } from '~/lib/database.types';
import { isAdmin, loadAskMuProfile } from '~/lib/server/ask-mu-profile';

import { AppPage } from '../../../_components/app-page';
import {
  BADGE_PENDING,
  BUTTON_GHOST,
  BUTTON_PRIMARY,
  CARD,
  EmptyState,
  Field,
  HINT,
  ICON,
  INPUT,
  LINK,
  LIST,
  RowsSkeleton,
  SMALL,
  Waiting,
} from '../../../_components/ui';
import {
  AUDIT_AREAS,
  AuditParams,
  AuditParamsSchema,
  auditQuery,
} from '../_lib/admin.schema';

const PATH = pathsConfig.app.adminAudit;

const PAGE_SIZE = 50;

// A rejected notice keeps its whole text, so long values are cut on screen only
const SHOWN_LENGTH = 300;

export const generateMetadata = async () => {
  const t = await getTranslations('askMu.admin');

  return { title: t('audit') };
};

function asObject(value: Json) {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? value
    : {};
}

function show(value: Json | undefined) {
  if (value === null || value === undefined) {
    return '—';
  }

  const text = typeof value === 'string' ? value : JSON.stringify(value);

  return text.length > SHOWN_LENGTH ? `${text.slice(0, SHOWN_LENGTH)}…` : text;
}

async function AuditPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const profile = await loadAskMuProfile();

  if (!isAdmin(profile)) {
    notFound();
  }

  const params = AuditParamsSchema.parse(await searchParams);
  const { before, who, area, from, to } = params;
  // The filters (with the people to filter by) are the frame; the entries, which they
  // change, stream in their own <Suspense> keyed by the address
  const [t, format, locale, actors] = await Promise.all([
    getTranslations('askMu'),
    getFormatter(),
    getLocale(),
    getSupabaseServerClient().rpc('ask_mu_audit_actors'),
  ]);

  if (actors.error) {
    throw actors.error;
  }

  const query = auditQuery(params);
  const active = [who, area, from, to].filter(Boolean).length;

  return (
    <AppPage
      backHref={pathsConfig.app.home}
      description={t('admin.auditDescription')}
      title={t('admin.audit')}
    >
      <details className={`${CARD} group`} open={active > 0}>
        <summary
          className={
            'flex min-h-12 cursor-pointer list-none items-center gap-2 px-3.5 text-[15px] leading-5 font-semibold [&::-webkit-details-marker]:hidden'
          }
          data-test={'audit-filters'}
        >
          <ListFilter {...ICON} className={'size-5'} />
          {t('admin.filters')}
          {active > 0 ? (
            <span className={BADGE_PENDING}>{format.number(active)}</span>
          ) : null}
        </summary>

        <Form
          action={getPathname({ href: PATH, locale })}
          className={'flex flex-col gap-3 px-3.5 pb-3.5'}
          key={query}
        >
          <Field id={'audit-who'} label={t('admin.filterWho')}>
            <select
              className={INPUT}
              defaultValue={who ?? ''}
              id={'audit-who'}
              name={'who'}
            >
              <option value={''}>{t('admin.everyone')}</option>
              {actors.data.map((actor) => (
                <option key={actor.id} value={actor.id}>
                  {actor.name || actor.email}
                </option>
              ))}
              <option value={'system'}>{t('admin.noActor')}</option>
            </select>
          </Field>

          <Field id={'audit-area'} label={t('admin.filterArea')}>
            <select
              className={INPUT}
              defaultValue={area ?? ''}
              id={'audit-area'}
              name={'area'}
            >
              <option value={''}>{t('admin.allAreas')}</option>
              {AUDIT_AREAS.map((value) => (
                <option key={value} value={value}>
                  {t(`admin.areas.${value}`)}
                </option>
              ))}
            </select>
          </Field>

          <div className={'grid grid-cols-2 gap-2.5'}>
            <Field id={'audit-from'} label={t('admin.filterFrom')}>
              <input
                className={INPUT}
                defaultValue={from}
                id={'audit-from'}
                name={'from'}
                type={'date'}
              />
            </Field>
            <Field id={'audit-to'} label={t('admin.filterTo')}>
              <input
                className={INPUT}
                defaultValue={to}
                id={'audit-to'}
                name={'to'}
                type={'date'}
              />
            </Field>
          </div>

          <div className={'flex gap-2'}>
            <button
              className={cn(BUTTON_PRIMARY, SMALL)}
              data-test={'audit-apply'}
              type={'submit'}
            >
              {t('admin.apply')}
            </button>
            <Link className={cn(BUTTON_GHOST, SMALL)} href={PATH}>
              {t('admin.clear')}
            </Link>
          </div>
        </Form>
      </details>

      <Suspense
        fallback={
          <Waiting className={'flex flex-col gap-3.5'}>
            <Skeleton className={'h-[18px] w-32'} />
            <RowsSkeleton />
          </Waiting>
        }
        key={`${query}|${before ?? ''}`}
      >
        <Entries active={active} locale={locale} params={params} />
      </Suspense>
    </AppPage>
  );
}

async function Entries({
  params,
  active,
  locale,
}: {
  params: AuditParams;
  active: number;
  locale: string;
}) {
  const { before, who, area, from, to } = params;
  const [t, format, entries] = await Promise.all([
    getTranslations('askMu'),
    getFormatter(),
    getSupabaseServerClient().rpc('ask_mu_audit_entries', {
      p_before: before,
      p_limit: PAGE_SIZE,
      p_actor: who,
      p_area: area,
      p_from: from,
      p_to: to,
    }),
  ]);

  if (entries.error) {
    throw entries.error;
  }

  const data = entries.data;
  const last = data.at(-1);
  const query = auditQuery(params);

  return (
    <>
      <div className={'flex items-center justify-between gap-3'}>
        <p className={HINT} data-test={'audit-count'}>
          {before ? null : t('admin.matches', { n: data[0]?.total ?? 0 })}
        </p>
        <a
          className={`${LINK} shrink-0`}
          data-test={'audit-csv'}
          download
          href={`${getPathname({ href: `${PATH}/csv`, locale })}${query ? `?${query}` : ''}`}
        >
          <Download {...ICON} className={'size-4'} />
          {t('admin.downloadCsv')}
        </a>
      </div>

      {data.length === 0 ? (
        <EmptyState
          data-test={'audit-empty'}
          title={active > 0 ? t('admin.noMatches') : t('admin.nothingHere')}
        />
      ) : (
        <ol className={LIST}>
          {data.map((entry) => {
            const oldValues = asObject(entry.old_value);
            const newValues = asObject(entry.new_value);
            const fields = [
              ...new Set([
                ...Object.keys(oldValues),
                ...Object.keys(newValues),
              ]),
            ];

            return (
              <li
                className={
                  'border-line flex flex-col gap-2 border-t px-4 py-3.5 first:border-t-0'
                }
                data-test={'audit-row'}
                key={entry.id}
              >
                <p className={'text-[15px] leading-[22px] wrap-anywhere'}>
                  <b className={'font-semibold'}>
                    {entry.actor_email ? entry.actor_name : t('admin.noActor')}
                  </b>{' '}
                  <span className={'text-ink-muted'}>{entry.action}</span>
                </p>

                <p
                  className={
                    'text-ink-muted text-xs leading-4 font-medium wrap-anywhere'
                  }
                >
                  {[
                    format.dateTime(new Date(entry.created_at), {
                      dateStyle: 'medium',
                      timeStyle: 'medium',
                    }),
                    entry.actor_email,
                    entry.entity_id,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </p>

                {fields.map((field) => (
                  <dl
                    className={
                      'bg-surface-sunken m-0 flex flex-col gap-1 rounded-[8px] px-3 py-2 text-[13px] leading-[18px]'
                    }
                    key={field}
                  >
                    <dt className={'text-ink-muted font-semibold'}>{field}</dt>

                    <dd
                      className={
                        'm-0 flex min-w-0 flex-wrap items-center gap-x-1.5 wrap-anywhere'
                      }
                    >
                      {field in oldValues ? (
                        <span>
                          {t('admin.before')}: <b>{show(oldValues[field])}</b>
                        </span>
                      ) : null}

                      {field in oldValues && field in newValues ? (
                        <ChevronRight
                          {...ICON}
                          className={'text-ink-muted size-3.5'}
                        />
                      ) : null}

                      {field in newValues ? (
                        <span>
                          {t('admin.after')}: <b>{show(newValues[field])}</b>
                        </span>
                      ) : null}
                    </dd>
                  </dl>
                ))}
              </li>
            );
          })}
        </ol>
      )}

      {last && data.length === PAGE_SIZE ? (
        <Link
          className={`${LINK} self-end`}
          data-test={'audit-older'}
          href={`${PATH}?${query ? `${query}&` : ''}before=${last.id}`}
        >
          {t('admin.older')}
        </Link>
      ) : null}
    </>
  );
}

export default AuditPage;
