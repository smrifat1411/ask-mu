import { Suspense } from 'react';

import Form from 'next/form';
import { notFound } from 'next/navigation';

import { ChevronRight, PencilLine } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { getFormatter, getLocale, getTranslations } from 'next-intl/server';

import { Link, getPathname } from '@kit/i18n/navigation';
import { getSupabaseServerClient } from '@kit/supabase/server-client';
import { Skeleton } from '@kit/ui/skeleton';
import { cn } from '@kit/ui/utils';

import pathsConfig from '~/config/paths.config';
import { isAdmin, loadAskMuProfile } from '~/lib/server/ask-mu-profile';

import { AppPage } from '../../../_components/app-page';
import {
  BADGE_PENDING,
  BADGE_QUIET,
  BADGE_SUCCESS,
  BUTTON_SECONDARY,
  EYEBROW,
  EmptyState,
  HINT,
  ICON,
  LIST,
  ROW,
  ROW_SUB,
  ROW_TITLE,
  RowsSkeleton,
  SMALL,
  SearchField,
  TAGLINE,
  TabNav,
  Waiting,
} from '../../../_components/ui';
import { AdminParamsSchema } from '../_lib/admin.schema';
import { DoneButton, RemoveTaught, TeachButton } from './_components/teach';

const PATH = pathsConfig.app.adminQuestions;

// Newest first. The log goes after 90 days and the rest after a year, so lists stay short.
const SHOWN = 50;

const TABS = ['todo', 'log', 'taught'] as const;

const OUTCOME_BADGE: Record<string, string> = {
  answered: BADGE_SUCCESS,
  unsure: BADGE_PENDING,
  not_yet: BADGE_PENDING,
  service_down: BADGE_PENDING,
  declined: BADGE_QUIET,
  personal: BADGE_QUIET,
};

const ITEM =
  'border-line flex flex-col gap-1 border-t px-4 py-3.5 first:border-t-0';
const ITEM_TITLE = 'text-[15px] leading-[22px] font-semibold wrap-anywhere';
const META = 'text-ink-muted text-xs leading-4 font-medium';

export const generateMetadata = async () => {
  const t = await getTranslations('askMu.admin');

  return { title: t('questions') };
};

// The search goes to ilike: its own wildcards are taken as letters, and PostgREST's * goes
function likePattern(text: string) {
  return `%${text.replace(/[\\%_]/g, '\\$&').replaceAll('*', ' ')}%`;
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

  const { tab, q } = AdminParamsSchema.parse(await searchParams);
  const t = await getTranslations('askMu');

  // The tabs never wait (the To do number streams into its label); each tab's lists wait
  // in their own <Suspense>, keyed by the tab
  return (
    <AppPage
      backHref={pathsConfig.app.home}
      tabs={
        <Suspense fallback={<QuestionsTabs tab={tab} />}>
          <CountedTabs tab={tab} />
        </Suspense>
      }
      title={t('admin.questions')}
    >
      <Suspense
        fallback={
          <Waiting className={'flex flex-col gap-3.5'}>
            <Skeleton className={'h-[22px] w-4/5'} />
            <RowsSkeleton />
          </Waiting>
        }
        key={tab}
      >
        <TabBody q={q} tab={tab} />
      </Suspense>
    </AppPage>
  );
}

type Tab = (typeof TABS)[number];

function QuestionsTabs({ tab, todo = 0 }: { tab: Tab; todo?: number }) {
  const t = useTranslations('askMu');

  return (
    <TabNav
      label={t('admin.questions')}
      tabs={TABS.map((key) => ({
        key: `questions-${key}`,
        href: key === 'todo' ? PATH : `${PATH}?tab=${key}`,
        label:
          key === 'todo' && todo > 0
            ? t('questions.todoCount', { count: todo })
            : t(`questions.tabs.${key}`),
        current: key === tab,
      }))}
    />
  );
}

async function CountedTabs({ tab }: { tab: Tab }) {
  const client = getSupabaseServerClient();
  const counts = await Promise.all(
    (['chat_unanswered', 'chat_reports'] as const).map((table) =>
      client
        .from(table)
        .select('id', { count: 'exact', head: true })
        .eq('status', 'open'),
    ),
  );

  return (
    <QuestionsTabs
      tab={tab}
      todo={counts.reduce((sum, { count }) => sum + (count ?? 0), 0)}
    />
  );
}

async function TabBody({ tab, q }: { tab: Tab; q: string | undefined }) {
  const client = getSupabaseServerClient();
  const [t, format, locale] = await Promise.all([
    getTranslations('askMu'),
    getFormatter(),
    getLocale(),
  ]);

  const formatTime = (value: string) =>
    format.dateTime(new Date(value), {
      dateStyle: 'medium',
      timeStyle: 'short',
    });

  let logQuery = client
    .from('chat_questions')
    .select('id, message, outcome, content_key, created_at');

  if (q) {
    logQuery = logQuery.ilike('message', likePattern(q));
  }

  const [unanswered, reports, log, taught, people] = await Promise.all([
    client
      .from('chat_unanswered')
      .select('id, message, reason, created_at', { count: 'exact' })
      .eq('status', 'open')
      .order('created_at', { ascending: false })
      .limit(SHOWN),
    client
      .from('chat_reports')
      .select('id, message, reason, note, content_key, created_at', {
        count: 'exact',
      })
      .eq('status', 'open')
      .order('created_at', { ascending: false })
      .limit(SHOWN),
    tab === 'log'
      ? logQuery.order('created_at', { ascending: false }).limit(SHOWN)
      : null,
    tab === 'taught'
      ? client
          .from('taught_questions')
          .select('id, question, content_key, created_at, taught_by')
          .order('created_at', { ascending: false })
      : null,
    // Everyone who taught is in the audit log, which names them
    tab === 'taught' ? client.rpc('ask_mu_audit_actors') : null,
  ]);

  const failed = [unanswered, reports, log, taught, people].find(
    (result) => result?.error,
  );

  if (failed?.error) {
    throw failed.error;
  }

  // Narrowed by the check above, which TypeScript cannot follow through find
  const openQuestions = unanswered.data ?? [];
  const openReports = reports.data ?? [];

  const keys = [
    ...openReports,
    ...(log?.data ?? []),
    ...(taught?.data ?? []),
  ].flatMap(({ content_key }) => content_key ?? []);

  const titles = new Map<string, string>();

  if (keys.length > 0) {
    const { data, error } = await client
      .from('content')
      .select('key, title_en, title_bn')
      .in('key', [...new Set(keys)]);

    if (error) {
      throw error;
    }

    for (const row of data) {
      const title =
        locale === 'bn'
          ? (row.title_bn ?? row.title_en)
          : (row.title_en ?? row.title_bn);

      titles.set(row.key!, title ?? row.key!);
    }
  }

  const todo = (unanswered.count ?? 0) + (reports.count ?? 0);
  const names = new Map(
    (people?.data ?? []).map(({ id, name, email }) => [id, name || email]),
  );

  return (
    <>
      {tab === 'todo' ? (
        <>
          <p className={TAGLINE}>{t('questions.text')}</p>

          {todo === 0 ? (
            <EmptyState
              data-test={'questions-empty'}
              mood={'success'}
              text={t('questions.todoEmptyText')}
              title={t('questions.todoEmpty')}
            />
          ) : null}

          {openQuestions.length > 0 ? (
            <>
              <h2 className={EYEBROW}>
                {t('questions.unanswered', { count: unanswered.count ?? 0 })}
              </h2>

              <ul className={LIST}>
                {openQuestions.map((item) => (
                  <li
                    className={ITEM}
                    data-test={'todo-unanswered'}
                    key={item.id}
                  >
                    <p className={ITEM_TITLE}>“{item.message}”</p>

                    <p className={META}>
                      {t(`admin.reasons.${item.reason}`)} ·{' '}
                      {formatTime(item.created_at)}
                    </p>

                    <div className={'mt-1.5 flex flex-wrap gap-2'}>
                      <TeachButton
                        from={{ source: 'unanswered', id: item.id }}
                        question={item.message}
                      />
                    </div>
                  </li>
                ))}
              </ul>
            </>
          ) : null}

          {openReports.length > 0 ? (
            <>
              <h2 className={EYEBROW}>
                {t('questions.notHelpful', { count: reports.count ?? 0 })}
              </h2>

              <ul className={LIST}>
                {openReports.map((item) => {
                  const title = item.content_key
                    ? titles.get(item.content_key)
                    : null;

                  return (
                    <li
                      className={ITEM}
                      data-test={'todo-report'}
                      key={item.id}
                    >
                      <p className={ITEM_TITLE}>“{item.message}”</p>

                      {item.note ? (
                        <p
                          className={
                            'text-ink-muted text-sm leading-5 wrap-anywhere'
                          }
                        >
                          “{item.note}”
                        </p>
                      ) : null}

                      <p className={META}>
                        {[
                          t(
                            item.reason === 'wrong'
                              ? 'questions.whyWrong'
                              : 'questions.whyMissed',
                          ),
                          title ? t('questions.got', { row: title }) : null,
                          formatTime(item.created_at),
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </p>

                      <div className={'mt-1.5 flex flex-wrap gap-2'}>
                        {item.reason === 'wrong' ? (
                          <>
                            {item.content_key ? (
                              <Link
                                className={cn(BUTTON_SECONDARY, SMALL)}
                                data-test={'questions-open-answer'}
                                href={`${pathsConfig.app.review}?key=${encodeURIComponent(item.content_key)}`}
                              >
                                <PencilLine {...ICON} className={'size-4'} />
                                {t('questions.openAnswer')}
                              </Link>
                            ) : null}

                            <DoneButton id={item.id} />
                          </>
                        ) : (
                          <TeachButton
                            from={{ source: 'report', id: item.id }}
                            question={item.message}
                          />
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            </>
          ) : null}

          {Math.max(openQuestions.length, openReports.length) >= SHOWN ? (
            <p className={HINT}>{t('questions.shown', { count: SHOWN })}</p>
          ) : null}
        </>
      ) : null}

      {log ? (
        <>
          <p className={TAGLINE}>{t('questions.logText')}</p>

          <Form
            action={getPathname({ href: PATH, locale })}
            key={q}
            role={'search'}
          >
            <input name={'tab'} type={'hidden'} value={'log'} />
            <SearchField
              data-test={'questions-log-search'}
              defaultValue={q}
              label={t('questions.logSearch')}
              name={'q'}
            />
          </Form>

          {log.data!.length === 0 ? (
            <p className={HINT}>
              {t(q ? 'questions.logNone' : 'questions.logEmpty')}
            </p>
          ) : (
            <ul className={LIST}>
              {log.data!.map((item) => (
                <li key={item.id}>
                  <TeachButton
                    from={{ source: 'log', id: String(item.id) }}
                    question={item.message}
                  >
                    <span className={'min-w-0 flex-1 py-1.5'}>
                      <span className={cn(ROW_TITLE, 'block wrap-anywhere')}>
                        “{item.message}”
                      </span>

                      <span className={cn(ROW_SUB, 'block')}>
                        {[
                          item.content_key
                            ? titles.get(item.content_key)
                            : null,
                          formatTime(item.created_at),
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </span>
                    </span>

                    <span className={OUTCOME_BADGE[item.outcome]}>
                      {t(`questions.outcomes.${item.outcome}`)}
                    </span>
                  </TeachButton>
                </li>
              ))}
            </ul>
          )}
        </>
      ) : null}

      {taught ? (
        <>
          <p className={TAGLINE}>{t('questions.taughtText')}</p>

          {taught.data!.length === 0 ? (
            <p className={HINT}>{t('questions.taughtEmpty')}</p>
          ) : (
            <ul className={LIST}>
              {taught.data!.map((item) => (
                <li
                  className={cn(ROW, 'items-start py-3')}
                  data-test={'taught-row'}
                  key={item.id}
                >
                  <span className={'min-w-0 flex-1'}>
                    <span className={cn(ROW_TITLE, 'block wrap-anywhere')}>
                      “{item.question}”
                    </span>

                    <span className={cn(ROW_SUB, 'flex items-center gap-1')}>
                      <ChevronRight {...ICON} className={'size-4 shrink-0'} />
                      {titles.get(item.content_key) ?? item.content_key}
                    </span>

                    <span className={cn(ROW_SUB, 'block')}>
                      {t('questions.taughtBy', {
                        who:
                          (item.taught_by && names.get(item.taught_by)) ?? '—',
                        when: format.dateTime(new Date(item.created_at), {
                          dateStyle: 'medium',
                        }),
                      })}
                    </span>
                  </span>

                  <RemoveTaught id={item.id} />
                </li>
              ))}
            </ul>
          )}
        </>
      ) : null}
    </>
  );
}

export default QuestionsPage;
