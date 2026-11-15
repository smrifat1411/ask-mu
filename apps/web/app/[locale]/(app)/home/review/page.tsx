import { Suspense } from 'react';

import { notFound } from 'next/navigation';

import { Settings } from 'lucide-react';
import { getFormatter, getTranslations } from 'next-intl/server';

import { Link } from '@kit/i18n/navigation';
import { getSupabaseServerClient } from '@kit/supabase/server-client';
import { Skeleton } from '@kit/ui/skeleton';

import pathsConfig from '~/config/paths.config';
import {
  canReviewContent,
  canVerifyNotices,
  countContentToReview,
  isAdmin,
  loadAskMuProfile,
  loadAutoApprove,
  loadUnverifiedNotices,
} from '~/lib/server/ask-mu-profile';

import { AppPage } from '../../_components/app-page';
import {
  Banner,
  ChipNav,
  EmptyState,
  HINT,
  ICON,
  LINK,
  LIST,
  RowsSkeleton,
  TAGLINE,
  TabNav,
  Waiting,
} from '../../_components/ui';
import { NoticeCard } from '../../notices/_components/notice-feed';
import {
  ContentReviewCard,
  ReviewRow,
} from './_components/content-review-card';
import { NoticeReviewButtons } from './_components/notice-review-buttons';
import {
  REVIEW_KINDS,
  REVIEW_PAGE_SIZE,
  REVIEW_STATES,
  ReviewParams,
  ReviewParamsSchema,
  reviewHref,
} from './_lib/review.schema';

const PATH = pathsConfig.app.review;

// Named because the column grants on content refuse select('*')
const COLUMNS =
  'key, kind, topic, title_en, title_bn, body_en, body_bn, office, contact, source_url, needs_review, last_reviewed_at, auto_approved, rejected_at, edited_at, source_page, knowledge_sources(name)';

const OUT_OF_RANGE = 'PGRST103';

export const generateMetadata = async () => {
  const t = await getTranslations('askMu.review');

  return { title: t('title') };
};

// RLS lets staff read every row. The office filter keeps their queue to their section,
// and ask_mu_can_review_content refuses anything outside it whatever this shows.
async function loadQueue(params: ReviewParams, office: string | null) {
  let query = getSupabaseServerClient()
    .from('content')
    .select(COLUMNS, { count: 'exact' });

  if (office) {
    query = query.eq('office', office);
  }

  if (params.kind !== 'all') {
    query = query.eq('kind', params.kind);
  }

  if (params.key) {
    query = query.eq('key', params.key);
  } else if (params.state === 'draft') {
    query = query.is('last_reviewed_at', null).is('rejected_at', null);
  } else if (params.state === 'flagged') {
    query = query.eq('needs_review', true).not('last_reviewed_at', 'is', null);
  } else if (params.state === 'auto') {
    query = query.eq('auto_approved', true);
  } else if (params.state === 'approved') {
    // Read by a person; the rule's approvals have their own chip
    query = query
      .not('last_reviewed_at', 'is', null)
      .eq('auto_approved', false);
  } else {
    query = query.not('rejected_at', 'is', null);
  }

  const offset = (params.page - 1) * REVIEW_PAGE_SIZE;

  const { data, count, error } = await query
    .order('office', { nullsFirst: true })
    .order('title_en')
    .order('key')
    .range(offset, offset + REVIEW_PAGE_SIZE - 1);

  if (error?.code === OUT_OF_RANGE) {
    return { rows: [] as ReviewRow[], total: 0 };
  }

  if (error) {
    throw error;
  }

  return { rows: data as ReviewRow[], total: count ?? 0 };
}

async function ReviewPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const profile = await loadAskMuProfile();
  const reviewsContent = canReviewContent(profile);
  const verifiesNotices = canVerifyNotices(profile);

  if (!reviewsContent && !verifiesNotices) {
    notFound();
  }

  const params = ReviewParamsSchema.parse(await searchParams);
  const office = profile.role === 'staff' ? profile.office : null;

  // A teacher only verifies notices, so the page is that list with no tabs
  const tab = reviewsContent ? params.tab : 'notices';

  const answers = reviewsContent && tab === 'answers';

  // The tabs' counts and the automatic-approval line are the frame, so they load here; the
  // queue, which the filters change, streams in its own <Suspense> below the filters
  const [t, format, notices, toReview, auto] = await Promise.all([
    getTranslations('askMu'),
    getFormatter(),
    verifiesNotices ? loadUnverifiedNotices() : [],
    reviewsContent ? countContentToReview(office) : 0,
    answers ? loadAutoApprove() : null,
  ]);

  const tabs =
    reviewsContent && verifiesNotices ? (
      <TabNav
        label={t('review.title')}
        tabs={(['answers', 'notices'] as const).map((key) => ({
          key,
          href: reviewHref(PATH, { ...params, tab: key, page: 1 }),
          label: t(`review.tabs.${key}`, {
            count: format.number(key === 'answers' ? toReview : notices.length),
          }),
          current: tab === key,
        }))}
      />
    ) : null;

  return (
    <AppPage
      backHref={pathsConfig.app.home}
      tabs={tabs}
      title={t(reviewsContent ? 'review.title' : 'review.verifyTitle')}
    >
      {tab === 'notices' ? (
        notices.length === 0 ? (
          <EmptyState
            data-test={'review-notices-empty'}
            title={t('review.noticesEmpty')}
          />
        ) : (
          <>
            <p className={TAGLINE}>
              {profile.role === 'teacher' && profile.department
                ? t('review.noticesScopeTeacher', {
                    department: profile.department.toUpperCase(),
                  })
                : t('review.noticesScope')}
            </p>

            {notices.map((notice) => (
              <div
                className={'flex flex-col gap-2'}
                data-test={'review-notice'}
                key={notice.id}
              >
                <NoticeCard notice={notice} />
                <NoticeReviewButtons id={notice.id} />
              </div>
            ))}
          </>
        )
      ) : null}

      {answers ? (
        <>
          {auto?.is_on ? (
            <Banner
              data-test={'review-auto-line'}
              icon={<Settings {...ICON} />}
              tone={'warn'}
            >
              {t('review.autoLine', {
                name: auto.by_name ?? '—',
                date: auto.since
                  ? format.dateTime(new Date(auto.since), {
                      dateStyle: 'medium',
                      timeStyle: 'short',
                    })
                  : '—',
              })}{' '}
              {isAdmin(profile) ? (
                <Link
                  className={'font-semibold underline'}
                  href={pathsConfig.app.adminAppSettings}
                >
                  {t('admin.appSettings')}
                </Link>
              ) : null}
            </Banner>
          ) : null}

          <p className={TAGLINE}>
            {office
              ? t('review.descriptionOffice', { office })
              : t('review.description')}
          </p>

          <ChipNav
            chips={REVIEW_STATES.map((state) => ({
              key: `review-state-${state}`,
              href: reviewHref(PATH, { ...params, state, page: 1 }),
              label: t(`review.states.${state}`),
              current: state === params.state,
            }))}
            label={t('review.stateLabel')}
          />

          <ChipNav
            chips={REVIEW_KINDS.map((kind) => ({
              key: `review-kind-${kind}`,
              href: reviewHref(PATH, { ...params, kind, page: 1 }),
              label: t(`review.kinds.${kind}`),
              current: kind === params.kind,
            }))}
            label={t('review.kindLabel')}
          />

          <Suspense
            fallback={
              <Waiting className={'flex flex-col gap-3.5'}>
                <Skeleton className={'h-[18px] w-28'} />
                <RowsSkeleton />
              </Waiting>
            }
            key={JSON.stringify(params)}
          >
            <AnswersQueue office={office} params={params} />
          </Suspense>
        </>
      ) : null}
    </AppPage>
  );
}

/** The answers the filters ask for, a page at a time: the count, the rows, the pages. */
async function AnswersQueue({
  params,
  office,
}: {
  params: ReviewParams;
  office: string | null;
}) {
  const [t, queue] = await Promise.all([
    getTranslations('askMu'),
    loadQueue(params, office),
  ]);

  const pages = Math.max(1, Math.ceil(queue.total / REVIEW_PAGE_SIZE));

  return (
    <>
      {queue.rows.length ? (
        <>
          <p className={HINT} data-test={'review-count'}>
            {t('review.count', { count: queue.total })}
          </p>

          <ul className={LIST}>
            {queue.rows.map((row) => (
              <ContentReviewCard
                key={`${row.key}-${row.last_reviewed_at}-${row.rejected_at}-${row.edited_at}`}
                row={row}
              />
            ))}
          </ul>
        </>
      ) : (
        <EmptyState
          data-test={'review-answers-empty'}
          text={t('review.answersEmptyText')}
          title={t('review.answersEmpty')}
        />
      )}

      {pages > 1 ? (
        <nav
          aria-label={t('notices.pagination')}
          className={'flex items-center justify-between gap-2'}
        >
          {params.page > 1 ? (
            <Link
              className={LINK}
              href={reviewHref(PATH, { ...params, page: params.page - 1 })}
            >
              {t('directory.previous')}
            </Link>
          ) : (
            <span />
          )}

          <span className={HINT}>
            {t('notices.pageOf', { page: params.page, pages })}
          </span>

          {params.page < pages ? (
            <Link
              className={LINK}
              href={reviewHref(PATH, { ...params, page: params.page + 1 })}
            >
              {t('directory.next')}
            </Link>
          ) : (
            <span />
          )}
        </nav>
      ) : null}
    </>
  );
}

export default ReviewPage;
