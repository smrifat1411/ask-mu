import Link from 'next/link';
import { notFound } from 'next/navigation';

import { getTranslations } from 'next-intl/server';

import { getSupabaseServerClient } from '@kit/supabase/server-client';
import { cn } from '@kit/ui/utils';

import pathsConfig from '~/config/paths.config';
import {
  canReviewContent,
  canVerifyNotices,
  loadAskMuProfile,
} from '~/lib/server/ask-mu-profile';

import { AppPage } from '../../_components/app-page';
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
  'key, kind, topic, title_en, title_bn, body_en, body_bn, office, contact, source_url, needs_review, last_reviewed_at, rejected_at, edited_at';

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

  if (params.state === 'draft') {
    query = query.is('last_reviewed_at', null).is('rejected_at', null);
  } else if (params.state === 'flagged') {
    query = query.eq('needs_review', true).not('last_reviewed_at', 'is', null);
  } else if (params.state === 'approved') {
    query = query.not('last_reviewed_at', 'is', null);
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

async function loadUnverifiedNotices() {
  const { data, error } = await getSupabaseServerClient().rpc(
    'ask_mu_unverified_notices',
  );

  if (error) {
    throw error;
  }

  return data;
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
  const t = await getTranslations('askMu');

  const [notices, queue] = await Promise.all([
    verifiesNotices ? loadUnverifiedNotices() : null,
    reviewsContent
      ? loadQueue(params, profile.role === 'staff' ? profile.office : null)
      : null,
  ]);

  const pages = queue
    ? Math.max(1, Math.ceil(queue.total / REVIEW_PAGE_SIZE))
    : 1;

  return (
    <AppPage
      description={
        profile.role === 'staff' && profile.office
          ? t('review.descriptionOffice', { office: profile.office })
          : t('review.description')
      }
      title={t('review.title')}
    >
      {notices ? (
        <section className={'flex flex-col gap-3'} aria-labelledby={'notices'}>
          <h2 className={'text-xl font-semibold'} id={'notices'}>
            {t('review.notices')}
          </h2>

          {notices.length === 0 ? (
            <p
              className={'text-muted-foreground text-sm'}
              data-test={'review-notices-empty'}
            >
              {t('review.noticesEmpty')}
            </p>
          ) : (
            notices.map((notice) => (
              <article
                className={'bg-card flex flex-col gap-3 rounded-2xl border p-4'}
                data-test={'review-notice'}
                key={notice.id}
              >
                <div className={'flex flex-col gap-1'}>
                  <h3 className={'font-semibold'}>{notice.title}</h3>

                  <p className={'text-muted-foreground text-sm'}>
                    {[
                      t(`notices.categories.${notice.category}`),
                      notice.department
                        ? t(`departments.${notice.department}`)
                        : t('notices.forEveryone'),
                      notice.batch
                        ? t('notices.forBatch', { batch: notice.batch })
                        : null,
                      notice.published_at
                        ? new Intl.DateTimeFormat('en-GB', {
                            dateStyle: 'medium',
                            timeZone: 'Asia/Dhaka',
                          }).format(new Date(notice.published_at))
                        : null,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </p>
                </div>

                {notice.body ? (
                  <p
                    className={
                      'line-clamp-6 text-sm break-words whitespace-pre-line'
                    }
                  >
                    {notice.body}
                  </p>
                ) : null}

                <div className={'flex flex-wrap gap-4 text-sm'}>
                  {notice.original_url ? (
                    <a
                      className={'underline underline-offset-4'}
                      href={notice.original_url}
                      rel={'noreferrer'}
                      target={'_blank'}
                    >
                      {t('notices.openOriginal')}
                    </a>
                  ) : null}

                  {notice.attachment_url ? (
                    <a
                      className={'underline underline-offset-4'}
                      href={notice.attachment_url}
                      rel={'noreferrer'}
                      target={'_blank'}
                    >
                      {t('notices.openFile')}
                    </a>
                  ) : null}
                </div>

                <NoticeReviewButtons id={notice.id} />
              </article>
            ))
          )}
        </section>
      ) : null}

      {queue ? (
        <section className={'flex flex-col gap-3'} aria-labelledby={'content'}>
          <h2 className={'text-xl font-semibold'} id={'content'}>
            {t('review.content')}
          </h2>

          <FilterLinks
            current={params.state}
            label={t('review.stateLabel')}
            links={REVIEW_STATES.map((state) => ({
              value: state,
              text: t(`review.states.${state}`),
              href: reviewHref(PATH, { ...params, state, page: 1 }),
            }))}
            test={'review-state'}
          />

          <FilterLinks
            current={params.kind}
            label={t('review.kindLabel')}
            links={REVIEW_KINDS.map((kind) => ({
              value: kind,
              text: t(`review.kinds.${kind}`),
              href: reviewHref(PATH, { ...params, kind, page: 1 }),
            }))}
            test={'review-kind'}
          />

          <p
            className={'text-muted-foreground text-sm'}
            data-test={'review-count'}
          >
            {t('review.count', { count: queue.total })}
          </p>

          {queue.rows.map((row) => (
            <ContentReviewCard
              key={`${row.key}-${row.last_reviewed_at}-${row.rejected_at}-${row.edited_at}`}
              row={row}
            />
          ))}

          {pages > 1 ? (
            <nav
              aria-label={t('notices.pagination')}
              className={'flex items-center justify-between text-sm'}
            >
              {params.page > 1 ? (
                <Link
                  className={
                    'inline-flex min-h-11 items-center font-medium underline-offset-4 hover:underline'
                  }
                  href={reviewHref(PATH, { ...params, page: params.page - 1 })}
                >
                  {t('directory.previous')}
                </Link>
              ) : (
                <span />
              )}

              <span className={'text-muted-foreground'}>
                {t('notices.pageOf', { page: params.page, pages })}
              </span>

              {params.page < pages ? (
                <Link
                  className={
                    'inline-flex min-h-11 items-center font-medium underline-offset-4 hover:underline'
                  }
                  href={reviewHref(PATH, { ...params, page: params.page + 1 })}
                >
                  {t('directory.next')}
                </Link>
              ) : (
                <span />
              )}
            </nav>
          ) : null}
        </section>
      ) : null}
    </AppPage>
  );
}

function FilterLinks({
  label,
  links,
  current,
  test,
}: {
  label: string;
  links: { value: string; text: string; href: string }[];
  current: string;
  test: string;
}) {
  return (
    <nav aria-label={label} className={'flex flex-wrap gap-2'}>
      {links.map((link) => (
        <Link
          aria-current={link.value === current ? 'page' : undefined}
          className={cn(
            'inline-flex min-h-9 items-center rounded-full border px-3.5 text-sm font-medium',
            link.value === current
              ? 'bg-primary text-primary-foreground border-transparent'
              : 'bg-card hover:bg-accent',
          )}
          data-test={`${test}-${link.value}`}
          href={link.href}
          key={link.value}
        >
          {link.text}
        </Link>
      ))}
    </nav>
  );
}

export default ReviewPage;
