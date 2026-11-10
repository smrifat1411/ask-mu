import Link from 'next/link';
import { notFound } from 'next/navigation';

import { getTranslations } from 'next-intl/server';

import { getSupabaseServerClient } from '@kit/supabase/server-client';

import pathsConfig from '~/config/paths.config';
import { Json } from '~/lib/database.types';
import { isAdmin, loadAskMuProfile } from '~/lib/server/ask-mu-profile';

import { AppPage } from '../../../_components/app-page';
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
  const t = await getTranslations('askMu');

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
    <AppPage description={t('admin.auditDescription')} title={t('admin.audit')}>
      {data.length === 0 ? (
        <p className={'text-muted-foreground text-sm'}>
          {t('admin.nothingHere')}
        </p>
      ) : (
        <ol className={'flex flex-col gap-3'}>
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
                  'bg-card flex flex-col gap-2 rounded-2xl border p-4 text-sm'
                }
                data-test={'audit-row'}
                key={entry.id}
              >
                <div className={'flex flex-wrap items-baseline gap-x-2'}>
                  <span className={'font-medium'}>{entry.action}</span>
                  <span className={'text-muted-foreground break-all'}>
                    {entry.entity_id}
                  </span>
                </div>

                <p className={'text-muted-foreground text-xs'}>
                  {new Intl.DateTimeFormat('en-GB', {
                    dateStyle: 'medium',
                    timeStyle: 'medium',
                    timeZone: 'Asia/Dhaka',
                  }).format(new Date(entry.created_at))}
                  {' · '}
                  {entry.actor_email
                    ? `${entry.actor_name} (${entry.actor_email})`
                    : t('admin.noActor')}
                </p>

                {fields.length > 0 ? (
                  <dl className={'grid gap-1'}>
                    {fields.map((field) => (
                      <div
                        className={'grid gap-x-2 sm:grid-cols-[10rem_1fr]'}
                        key={field}
                      >
                        <dt className={'text-muted-foreground'}>{field}</dt>
                        <dd className={'min-w-0 break-words'}>
                          {field in oldValues ? (
                            <span
                              className={'text-muted-foreground line-through'}
                            >
                              {show(oldValues[field])}
                            </span>
                          ) : null}
                          {field in oldValues && field in newValues
                            ? ' → '
                            : null}
                          {field in newValues ? (
                            <span>{show(newValues[field])}</span>
                          ) : null}
                        </dd>
                      </div>
                    ))}
                  </dl>
                ) : null}
              </li>
            );
          })}
        </ol>
      )}

      {last && data.length === PAGE_SIZE ? (
        <Link
          className={
            'inline-flex min-h-11 items-center self-end text-sm font-medium hover:underline'
          }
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
