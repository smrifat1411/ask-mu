import { Suspense } from 'react';

import { Building2, ChevronDown } from 'lucide-react';
import { getLocale, getTranslations } from 'next-intl/server';

import { Link } from '@kit/i18n/navigation';
import { Skeleton } from '@kit/ui/skeleton';
import { Trans } from '@kit/ui/trans';
import { cn } from '@kit/ui/utils';

import pathsConfig from '~/config/paths.config';

import { AppPage } from '../../_components/app-page';
import {
  EYEBROW,
  EmptyState,
  HINT,
  ICON,
  LINK,
  LIST,
  RowsSkeleton,
  Waiting,
} from '../../_components/ui';
import {
  ContentEmpty,
  ContentSource,
  ContentText,
  ContentWarning,
} from '../../admission/_components/content-sections';
import {
  ContentParams,
  DIRECTORY_PAGE_SIZE,
  contentHref,
  localized,
} from '../../admission/_lib/content-params';
import {
  ContentItem,
  loadDirectory,
  searchDirectory,
} from '../../admission/_lib/server/content.loader';
import { DirectorySearch } from './directory-search';

const PATH = pathsConfig.app.directory;

const EMPTY_PARAMS: ContentParams = { page: 1 };

/**
 * The Directory. The heading and the search paint at once; the list or the results wait in a
 * `<Suspense>` keyed by the address, so a search or a page shows its rows waiting.
 * `waiting` is the route's `loading.tsx`: the same screen with its rows absent.
 */
export function DirectoryScreen({
  params = EMPTY_PARAMS,
  waiting,
}: {
  params?: ContentParams;
  waiting?: boolean;
}) {
  const skeleton = (
    <Waiting className={'flex flex-col gap-3.5'}>
      <Skeleton className={'h-[18px] w-32'} />
      <RowsSkeleton lead rows={6} />
    </Waiting>
  );

  return (
    <AppPage
      backHref={pathsConfig.app.chat}
      description={<Trans i18nKey={'askMu.directory.tagline'} />}
      title={<Trans i18nKey={'askMu.directory.title'} />}
    >
      <DirectorySearch params={params} />

      {waiting ? (
        skeleton
      ) : (
        <Suspense fallback={skeleton} key={`${params.q ?? ''}|${params.page}`}>
          {params.q ? (
            <DirectoryResults query={params.q} />
          ) : (
            <DirectoryList params={params} />
          )}
        </Suspense>
      )}
    </AppPage>
  );
}

export async function DirectoryResults({ query }: { query: string }) {
  const [entries, t] = await Promise.all([
    searchDirectory(query),
    getTranslations('askMu.directory'),
  ]);

  if (entries.length === 0) {
    return <NoMatch />;
  }

  return (
    <>
      <p className={HINT} data-test={'directory-count'}>
        {t('matches', { count: entries.length })}
      </p>

      <ul className={LIST}>
        {entries.map((entry) => (
          <DirectoryRow
            entry={entry}
            key={entry.key}
            open={entries.length <= 3}
            showOffice
          />
        ))}
      </ul>

      <ShowAll />
    </>
  );
}

export async function DirectoryList({ params }: { params: ContentParams }) {
  const { entries, total } = await loadDirectory(params.page);

  if (entries.length === 0) {
    return params.page > 1 ? <NoMatch /> : <ContentEmpty />;
  }

  // Sorted by office, so an office is always one unbroken run
  const offices = new Map<string | null, ContentItem[]>();

  for (const entry of entries) {
    offices.set(entry.office, [...(offices.get(entry.office) ?? []), entry]);
  }

  const t = await getTranslations('askMu');
  const pages = Math.ceil(total / DIRECTORY_PAGE_SIZE);

  return (
    <>
      <p className={HINT} data-test={'directory-count'}>
        {t('directory.count', { count: total })}
      </p>

      {[...offices].map(([office, rows]) => (
        <section className={'flex flex-col gap-2'} key={office}>
          <h2 className={EYEBROW}>{office ?? t('knowledge.topics.other')}</h2>

          <ul className={LIST}>
            {rows.map((entry) => (
              <DirectoryRow entry={entry} key={entry.key} />
            ))}
          </ul>
        </section>
      ))}

      {pages > 1 ? (
        <nav
          aria-label={t('notices.pagination')}
          className={'flex items-center justify-between gap-4'}
        >
          <PageLink
            label={'previous'}
            page={params.page - 1}
            pages={pages}
            params={params}
            text={t('directory.previous')}
          />

          <span className={HINT}>
            {t('notices.pageOf', { page: params.page, pages })}
          </span>

          <PageLink
            label={'next'}
            page={params.page + 1}
            pages={pages}
            params={params}
            text={t('directory.next')}
          />
        </nav>
      ) : null}
    </>
  );
}

// A row reads like the prototype: initials, name and the first detail (the designation for
// a teacher). It opens on tap for the rest: email, extension, source and reviewed date.
// A changed source page or a short search result starts open.
async function DirectoryRow({
  entry,
  open = false,
  showOffice = false,
}: {
  entry: ContentItem;
  open?: boolean;
  showOffice?: boolean;
}) {
  const locale = await getLocale();
  const { title, titleLang, body, bodyLang } = localized(entry, locale);

  // The body opens with the name and office again, which the row already shows
  const details = body.split('\n').slice(1);
  const first = details[0]?.replace(/^[^:]{1,30}:\s*/, '');

  const sub = [first, showOffice ? entry.office : null]
    .filter(Boolean)
    .join(' · ');

  return (
    <li
      className={'border-line border-t first:border-t-0'}
      data-test={'directory-row'}
    >
      <details className={'group'} open={open || entry.needs_review}>
        <summary
          className={
            'active:bg-brand-soft flex min-h-14 cursor-pointer list-none items-center gap-3 px-4 py-2 focus-visible:-outline-offset-2 [&::-webkit-details-marker]:hidden'
          }
        >
          <span
            aria-hidden
            className={
              'bg-surface-sunken text-ink grid size-11 shrink-0 place-items-center rounded-full text-base leading-5 font-bold'
            }
          >
            {/\bcontact\b/i.test(entry.title_en ?? '') ? (
              <Building2 {...ICON} className={'size-5'} />
            ) : (
              initials(entry.title_en ?? '')
            )}
          </span>

          <div className={'min-w-0 flex-1'}>
            <h3
              className={'text-[15px] leading-[22px] font-semibold'}
              lang={titleLang}
            >
              {title}
            </h3>

            {sub ? (
              <span className={cn(HINT, 'block wrap-anywhere')} lang={bodyLang}>
                {sub}
              </span>
            ) : null}
          </div>

          <ChevronDown
            {...ICON}
            className={
              'text-ink-muted size-4 shrink-0 transition-transform group-open:rotate-180'
            }
          />
        </summary>

        <div className={'flex flex-col gap-1 pr-4 pb-3 pl-[72px]'}>
          <ContentWarning item={entry} />

          <ContentText
            className={'text-sm leading-[22px]'}
            lang={bodyLang}
            text={details.join('\n')}
          />

          <ContentSource item={entry} />
        </div>
      </details>
    </li>
  );
}

const HONORIFICS =
  /^(prof(essor)?|dr|md|mohammad|mohammed|mr|mrs|ms|engr|late|ph\.?d)\.?$/i;

function initials(name: string) {
  const words = name
    .replace(/\bPh\.?\s?D\.?$/i, '')
    .split(/\s+/)
    .filter((word) => word && !HONORIFICS.test(word));

  const letters = [words[0], words.length > 1 ? words.at(-1) : undefined]
    .map((word) => word?.match(/\p{L}/u)?.[0] ?? '')
    .join('');

  return letters.toUpperCase();
}

async function NoMatch() {
  const t = await getTranslations('askMu.directory');

  return (
    <EmptyState
      data-test={'directory-no-match'}
      text={t('noMatchHint')}
      title={t('noMatch')}
    >
      <ShowAll />
    </EmptyState>
  );
}

async function ShowAll() {
  const t = await getTranslations('askMu.directory');

  return (
    <Link className={cn(LINK, 'min-h-11 text-sm')} href={PATH}>
      {t('showAll')}
    </Link>
  );
}

function PageLink({
  label,
  page,
  pages,
  params,
  text,
}: {
  label: 'previous' | 'next';
  page: number;
  pages: number;
  params: ContentParams;
  text: string;
}) {
  if (page < 1 || page > pages) {
    return <span />;
  }

  return (
    <Link
      className={cn(LINK, 'min-h-11 text-sm')}
      data-test={`directory-page-${label}`}
      href={contentHref(PATH, params, { page })}
    >
      {text}
    </Link>
  );
}
