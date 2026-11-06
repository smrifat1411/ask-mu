import Link from 'next/link';

import { getTranslations } from 'next-intl/server';

import { Trans } from '@kit/ui/trans';

import pathsConfig from '~/config/paths.config';

import {
  ContentEmpty,
  ContentSource,
  ContentText,
  ContentWarning,
  LanguageSwitch,
} from '../../admission/_components/content-sections';
import {
  ContentLanguage,
  ContentParams,
  DIRECTORY_PAGE_SIZE,
  contentHref,
} from '../../admission/_lib/content-params';
import {
  ContentItem,
  loadDirectory,
  searchDirectory,
} from '../../admission/_lib/server/content.loader';

const PATH = pathsConfig.app.directory;

export async function DirectoryResults({
  params,
  query,
}: {
  params: ContentParams;
  query: string;
}) {
  const entries = await searchDirectory(query);

  if (entries.length === 0) {
    return <NoMatch lang={params.lang} />;
  }

  return (
    <>
      <LanguageSwitch params={params} path={PATH} />

      <p
        className={'text-muted-foreground text-sm'}
        data-test={'directory-count'}
      >
        <Trans
          i18nKey={'askMu.directory.matches'}
          values={{ count: entries.length }}
        />
      </p>

      <ul className={'bg-card divide-y rounded-2xl'}>
        {entries.map((entry) => (
          <DirectoryRow
            entry={entry}
            key={entry.key}
            lang={params.lang}
            showOffice
          />
        ))}
      </ul>

      <ShowAll lang={params.lang} />
    </>
  );
}

export async function DirectoryList({ params }: { params: ContentParams }) {
  const { entries, total } = await loadDirectory(params.page);

  if (entries.length === 0) {
    return params.page > 1 ? <NoMatch lang={params.lang} /> : <ContentEmpty />;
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
      <LanguageSwitch params={params} path={PATH} />

      <p
        className={'text-muted-foreground text-sm'}
        data-test={'directory-count'}
      >
        <Trans i18nKey={'askMu.directory.count'} values={{ count: total }} />
      </p>

      {[...offices].map(([office, rows]) => (
        <section className={'flex flex-col gap-2'} key={office}>
          <h2 className={'text-sm font-semibold'}>
            {office ?? t('knowledge.topics.other')}
          </h2>

          <ul className={'bg-card divide-y rounded-2xl'}>
            {rows.map((entry) => (
              <DirectoryRow entry={entry} key={entry.key} lang={params.lang} />
            ))}
          </ul>
        </section>
      ))}

      {pages > 1 ? (
        <nav
          aria-label={t('notices.pagination')}
          className={'flex items-center justify-between gap-4 text-sm'}
        >
          <PageLink
            label={'previous'}
            page={params.page - 1}
            params={params}
            pages={pages}
          />

          <span className={'text-muted-foreground'}>
            {t('notices.pageOf', { page: params.page, pages })}
          </span>

          <PageLink
            label={'next'}
            page={params.page + 1}
            params={params}
            pages={pages}
          />
        </nav>
      ) : null}
    </>
  );
}

// A body opens with the name and office again, which the row already shows
function DirectoryRow({
  entry,
  lang,
  showOffice = false,
}: {
  entry: ContentItem;
  lang: ContentLanguage;
  showOffice?: boolean;
}) {
  const body = (lang === 'bn' ? entry.body_bn : entry.body_en) ?? '';

  return (
    <li
      className={'flex flex-col gap-1 px-4 pt-3 pb-1'}
      data-test={'directory-row'}
    >
      <h3 className={'leading-snug font-semibold'} lang={lang}>
        {lang === 'bn' ? entry.title_bn : entry.title_en}
      </h3>

      {showOffice ? (
        <p className={'text-muted-foreground text-sm'}>{entry.office}</p>
      ) : null}

      <ContentWarning item={entry} />

      <ContentText lang={lang} text={body.slice(body.indexOf('\n') + 1)} />

      <ContentSource item={entry} />
    </li>
  );
}

function NoMatch({ lang }: { lang: ContentLanguage }) {
  return (
    <div
      className={'flex flex-col items-start gap-1 py-4'}
      data-test={'directory-no-match'}
    >
      <p className={'text-lg font-semibold'}>
        <Trans i18nKey={'askMu.directory.noMatch'} />
      </p>

      <p className={'text-muted-foreground'}>
        <Trans i18nKey={'askMu.directory.noMatchHint'} />
      </p>

      <ShowAll lang={lang} />
    </div>
  );
}

function ShowAll({ lang }: { lang: ContentLanguage }) {
  return (
    <Link
      className={
        'inline-flex min-h-11 w-fit items-center text-sm underline underline-offset-4'
      }
      href={contentHref(PATH, { lang, page: 1 })}
    >
      <Trans i18nKey={'askMu.directory.showAll'} />
    </Link>
  );
}

function PageLink({
  label,
  page,
  pages,
  params,
}: {
  label: 'previous' | 'next';
  page: number;
  pages: number;
  params: ContentParams;
}) {
  if (page < 1 || page > pages) {
    return <span />;
  }

  return (
    <Link
      className={
        'inline-flex min-h-11 items-center font-medium underline-offset-4 hover:underline'
      }
      data-test={`directory-page-${label}`}
      href={contentHref(PATH, params, { page })}
    >
      <Trans i18nKey={`askMu.directory.${label}`} />
    </Link>
  );
}
