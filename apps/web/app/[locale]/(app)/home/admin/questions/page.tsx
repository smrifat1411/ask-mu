import Link from 'next/link';
import { notFound } from 'next/navigation';

import { getTranslations } from 'next-intl/server';

import { getSupabaseServerClient } from '@kit/supabase/server-client';
import { cn } from '@kit/ui/utils';

import pathsConfig from '~/config/paths.config';
import { isAdmin, loadAskMuProfile } from '~/lib/server/ask-mu-profile';

import { AppPage } from '../../../_components/app-page';
import { ReportStatusSelect, TopicSelect } from '../_components/admin-forms';
import { AdminParamsSchema } from '../_lib/admin.schema';

const PATH = pathsConfig.app.adminQuestions;

// Newest first. Chat logs go after a year, so this list never grows past that.
const SHOWN = 50;

export const generateMetadata = async () => {
  const t = await getTranslations('askMu.admin');

  return { title: t('questions') };
};

function formatTime(value: string) {
  return new Intl.DateTimeFormat('en-GB', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'Asia/Dhaka',
  }).format(new Date(value));
}

async function QuestionsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const profile = await loadAskMuProfile();

  if (!isAdmin(profile)) {
    notFound();
  }

  const { show } = AdminParamsSchema.parse(await searchParams);
  const client = getSupabaseServerClient();
  const t = await getTranslations('askMu');

  let unansweredQuery = client
    .from('chat_unanswered')
    .select(
      'id, message, reason, topic, language, assigned_topic, created_at',
      { count: 'exact' },
    );
  let reportsQuery = client
    .from('chat_reports')
    .select('id, message, answer, content_key, status, created_at', {
      count: 'exact',
    });

  if (show === 'open') {
    unansweredQuery = unansweredQuery.is('assigned_topic', null);
    reportsQuery = reportsQuery.eq('status', 'open');
  }

  const [unanswered, reports] = await Promise.all([
    unansweredQuery.order('created_at', { ascending: false }).limit(SHOWN),
    reportsQuery.order('created_at', { ascending: false }).limit(SHOWN),
  ]);

  if (unanswered.error || reports.error) {
    throw unanswered.error ?? reports.error;
  }

  return (
    <AppPage
      description={t('admin.questionsDescription')}
      title={t('admin.questions')}
    >
      <nav aria-label={t('admin.showLabel')} className={'flex flex-wrap gap-2'}>
        {(['open', 'all'] as const).map((value) => (
          <Link
            aria-current={value === show ? 'page' : undefined}
            className={cn(
              'inline-flex min-h-9 items-center rounded-full border px-3.5 text-sm font-medium',
              value === show
                ? 'bg-primary text-primary-foreground border-transparent'
                : 'bg-card hover:bg-accent',
            )}
            data-test={`questions-show-${value}`}
            href={value === 'open' ? PATH : `${PATH}?show=all`}
            key={value}
          >
            {t(`admin.show.${value}`)}
          </Link>
        ))}
      </nav>

      <section aria-labelledby={'unanswered'} className={'flex flex-col gap-3'}>
        <h2 className={'text-xl font-semibold'} id={'unanswered'}>
          {t('admin.unanswered', { count: unanswered.count ?? 0 })}
        </h2>

        {unanswered.data.length === 0 ? (
          <p className={'text-muted-foreground text-sm'}>
            {t('admin.nothingHere')}
          </p>
        ) : (
          <ul className={'flex flex-col gap-3'}>
            {unanswered.data.map((item) => (
              <li
                className={
                  'bg-card flex flex-col gap-3 rounded-2xl border p-4 text-sm sm:flex-row sm:items-start sm:justify-between'
                }
                data-test={'unanswered-row'}
                key={item.id}
              >
                <div className={'flex min-w-0 flex-col gap-1'}>
                  <p className={'break-words'}>{item.message}</p>
                  <p className={'text-muted-foreground text-xs'}>
                    {[
                      formatTime(item.created_at),
                      t(`admin.reasons.${item.reason}`),
                      item.topic
                        ? t('admin.modelTopic', {
                            topic: t(`topics.${item.topic}`),
                          })
                        : null,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </p>
                </div>

                <TopicSelect id={item.id} topic={item.assigned_topic} />
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby={'reports'} className={'flex flex-col gap-3'}>
        <h2 className={'text-xl font-semibold'} id={'reports'}>
          {t('admin.reports', { count: reports.count ?? 0 })}
        </h2>

        {reports.data.length === 0 ? (
          <p className={'text-muted-foreground text-sm'}>
            {t('admin.nothingHere')}
          </p>
        ) : (
          <ul className={'flex flex-col gap-3'}>
            {reports.data.map((item) => (
              <li
                className={
                  'bg-card flex flex-col gap-3 rounded-2xl border p-4 text-sm sm:flex-row sm:items-start sm:justify-between'
                }
                data-test={'report-row'}
                key={item.id}
              >
                <div className={'flex min-w-0 flex-col gap-1'}>
                  <p className={'break-words'}>{item.message}</p>
                  {item.answer ? (
                    <p
                      className={
                        'text-muted-foreground line-clamp-3 break-words'
                      }
                    >
                      {item.answer}
                    </p>
                  ) : null}
                  <p className={'text-muted-foreground text-xs'}>
                    {[formatTime(item.created_at), item.content_key]
                      .filter(Boolean)
                      .join(' · ')}
                  </p>
                </div>

                <ReportStatusSelect id={item.id} status={item.status} />
              </li>
            ))}
          </ul>
        )}
      </section>
    </AppPage>
  );
}

export default QuestionsPage;
