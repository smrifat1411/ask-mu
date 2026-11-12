import { notFound } from 'next/navigation';

import { getFormatter, getTranslations } from 'next-intl/server';

import { getSupabaseServerClient } from '@kit/supabase/server-client';

import pathsConfig from '~/config/paths.config';
import { isAdmin, loadAskMuProfile } from '~/lib/server/ask-mu-profile';

import { AppPage } from '../../../_components/app-page';
import { EYEBROW, HINT, LIST, TabNav } from '../../../_components/ui';
import { ReportStatusSelect, TopicSelect } from '../_components/admin-forms';
import { AdminParamsSchema } from '../_lib/admin.schema';

const PATH = pathsConfig.app.adminQuestions;

// Newest first. Chat logs go after a year, so this list never grows past that.
const SHOWN = 50;

export const generateMetadata = async () => {
  const t = await getTranslations('askMu.admin');

  return { title: t('questions') };
};

const ROW =
  'border-line flex flex-col gap-2 border-t px-4 py-3.5 first:border-t-0';
const ROW_TITLE = 'text-[15px] leading-[22px] font-semibold wrap-anywhere';
const META = 'text-ink-muted text-xs leading-4 font-medium';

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
  const [t, format] = await Promise.all([
    getTranslations('askMu'),
    getFormatter(),
  ]);

  const formatTime = (value: string) =>
    format.dateTime(new Date(value), {
      dateStyle: 'medium',
      timeStyle: 'short',
    });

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
      backHref={pathsConfig.app.home}
      tabs={
        <TabNav
          label={t('admin.showLabel')}
          tabs={(['open', 'all'] as const).map((value) => ({
            key: `questions-show-${value}`,
            href: value === 'open' ? PATH : `${PATH}?show=all`,
            label: t(`admin.show.${value}`),
            current: value === show,
          }))}
        />
      }
      title={t('admin.questions')}
    >
      <p className={'text-ink-muted text-sm leading-[22px]'}>
        {t('admin.questionsDescription')}
      </p>

      <h2 className={EYEBROW}>
        {t('admin.unanswered', { count: unanswered.count ?? 0 })}
      </h2>

      {unanswered.data.length === 0 ? (
        <p className={HINT}>{t('admin.nothingHere')}</p>
      ) : (
        <ul className={LIST}>
          {unanswered.data.map((item) => (
            <li className={ROW} data-test={'unanswered-row'} key={item.id}>
              <p className={ROW_TITLE}>“{item.message}”</p>

              <p className={META}>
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

              <TopicSelect id={item.id} topic={item.assigned_topic} />
            </li>
          ))}
        </ul>
      )}

      <h2 className={EYEBROW}>
        {t('admin.reports', { count: reports.count ?? 0 })}
      </h2>

      {reports.data.length === 0 ? (
        <p className={HINT}>{t('admin.nothingHere')}</p>
      ) : (
        <ul className={LIST}>
          {reports.data.map((item) => (
            <li className={ROW} data-test={'report-row'} key={item.id}>
              <p className={ROW_TITLE}>“{item.message}”</p>

              {item.answer ? (
                <p
                  className={
                    'text-ink-muted line-clamp-3 text-sm leading-[22px] wrap-anywhere'
                  }
                >
                  {item.answer}
                </p>
              ) : null}

              <p className={META}>
                {[formatTime(item.created_at), item.content_key]
                  .filter(Boolean)
                  .join(' · ')}
              </p>

              <ReportStatusSelect id={item.id} status={item.status} />
            </li>
          ))}
        </ul>
      )}
    </AppPage>
  );
}

export default QuestionsPage;
