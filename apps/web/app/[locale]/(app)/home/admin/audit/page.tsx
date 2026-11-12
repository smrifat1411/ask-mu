import { notFound } from 'next/navigation';

import { ChevronRight } from 'lucide-react';
import { getFormatter, getTranslations } from 'next-intl/server';

import { Link } from '@kit/i18n/navigation';
import { getSupabaseServerClient } from '@kit/supabase/server-client';

import pathsConfig from '~/config/paths.config';
import { Json } from '~/lib/database.types';
import { isAdmin, loadAskMuProfile } from '~/lib/server/ask-mu-profile';

import { AppPage } from '../../../_components/app-page';
import { HINT, ICON, LINK, LIST } from '../../../_components/ui';
import { AdminParamsSchema } from '../_lib/admin.schema';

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

  const { before } = AdminParamsSchema.parse(await searchParams);
  const [t, format] = await Promise.all([
    getTranslations('askMu'),
    getFormatter(),
  ]);

  const { data, error } = await getSupabaseServerClient().rpc(
    'ask_mu_audit_entries',
    {
      p_before: before,
      p_limit: PAGE_SIZE,
    },
  );

  if (error) {
    throw error;
  }

  const last = data.at(-1);

  return (
    <AppPage
      backHref={pathsConfig.app.home}
      description={t('admin.auditDescription')}
      title={t('admin.audit')}
    >
      {data.length === 0 ? (
        <p className={HINT}>{t('admin.nothingHere')}</p>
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
          href={`${pathsConfig.app.adminAudit}?before=${last.id}`}
        >
          {t('admin.older')}
        </Link>
      ) : null}
    </AppPage>
  );
}

export default AuditPage;
