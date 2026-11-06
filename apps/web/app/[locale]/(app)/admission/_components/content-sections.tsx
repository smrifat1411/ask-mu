import Link from 'next/link';

import { ChevronDown, ExternalLink, TriangleAlert } from 'lucide-react';
import { getFormatter, getTranslations } from 'next-intl/server';

import { Trans } from '@kit/ui/trans';
import { cn } from '@kit/ui/utils';

import { LinkedText } from '../../_components/linked-text';
import {
  ContentLanguage,
  ContentParams,
  contentHref,
} from '../_lib/content-params';
import { ContentItem, loadContent } from '../_lib/server/content.loader';

const UNIVERSITY_CONTACT = 'https://metrouni.edu.bd/sites/university/contact';

/**
 * Approved rows of one kind, in the order of `topics`. A row with no topic, or a topic
 * not listed, goes in a last group, so a new topic can never hide a row.
 * Rows open on tap, because every answer in full is a very long page on a phone.
 * A flagged row starts open, so its warning is always seen (FR-KNW-06).
 */
export async function ContentSections({
  kind,
  params,
  path,
  topics,
}: {
  kind: 'admission' | 'service';
  params: ContentParams;
  path: string;
  topics: string[];
}) {
  const items = await loadContent(kind);

  if (items.length === 0) {
    return <ContentEmpty />;
  }

  const groups = [...topics, null]
    .map((topic) => ({
      topic,
      rows: items.filter((item) =>
        topic ? item.topic === topic : !topics.includes(item.topic ?? ''),
      ),
    }))
    .filter(({ rows }) => rows.length > 0);

  return (
    <>
      <LanguageSwitch params={params} path={path} />

      {groups.map(({ topic, rows }) => (
        <section className={'flex flex-col gap-2'} key={topic ?? 'other'}>
          <h2 className={'text-sm font-semibold'}>
            <Trans i18nKey={`askMu.knowledge.topics.${topic ?? 'other'}`} />
          </h2>

          <ul className={'bg-card divide-y overflow-hidden rounded-2xl'}>
            {rows.map((item) => (
              <li key={item.key}>
                <ContentRow item={item} lang={params.lang} />
              </li>
            ))}
          </ul>
        </section>
      ))}
    </>
  );
}

function ContentRow({
  item,
  lang,
}: {
  item: ContentItem;
  lang: ContentLanguage;
}) {
  return (
    <details
      className={'group'}
      data-test={'content-row'}
      open={item.needs_review}
    >
      <summary
        className={
          'hover:bg-accent flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 focus-visible:-outline-offset-2 [&::-webkit-details-marker]:hidden'
        }
      >
        <h3 className={'leading-snug font-semibold'} lang={lang}>
          {lang === 'bn' ? item.title_bn : item.title_en}
        </h3>

        <ChevronDown
          aria-hidden
          className={
            'text-muted-foreground size-4 shrink-0 transition-transform group-open:rotate-180'
          }
        />
      </summary>

      <div className={'flex flex-col gap-3 px-4 pb-4'}>
        <ContentWarning item={item} />

        <ContentText
          lang={lang}
          text={lang === 'bn' ? item.body_bn : item.body_en}
        />

        <dl
          className={
            'grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 text-sm'
          }
        >
          {item.office ? (
            <>
              <dt className={'text-muted-foreground'}>
                <Trans i18nKey={'askMu.knowledge.office'} />
              </dt>

              <dd data-test={'content-office'}>{item.office}</dd>
            </>
          ) : null}

          {item.contact ? (
            <>
              <dt className={'text-muted-foreground'}>
                <Trans i18nKey={'askMu.knowledge.contact'} />
              </dt>

              <dd className={'wrap-anywhere'} data-test={'content-contact'}>
                <LinkedText text={item.contact} />
              </dd>
            </>
          ) : null}
        </dl>

        <ContentSource item={item} />
      </div>
    </details>
  );
}

export function ContentText({
  lang,
  text,
}: {
  lang: ContentLanguage;
  text: string | null;
}) {
  return (
    <p
      className={'leading-relaxed wrap-anywhere whitespace-pre-line'}
      lang={lang}
    >
      <LinkedText text={text ?? ''} />
    </p>
  );
}

export function ContentWarning({ item }: { item: ContentItem }) {
  if (!item.needs_review) {
    return null;
  }

  return (
    <p
      className={
        'border-unverified bg-unverified-surface text-unverified flex gap-2 rounded-xl border border-dashed p-3 text-sm'
      }
      data-test={'content-warning'}
    >
      <TriangleAlert aria-hidden className={'mt-0.5 size-4 shrink-0'} />

      <span>
        <Trans i18nKey={'askMu.knowledge.changed'} />{' '}
        <a
          className={'font-medium underline underline-offset-4'}
          href={item.source_url ?? undefined}
          rel={'noopener noreferrer'}
          target={'_blank'}
        >
          <Trans i18nKey={'askMu.knowledge.checkSource'} />
        </a>
      </span>
    </p>
  );
}

export async function ContentSource({ item }: { item: ContentItem }) {
  const [format, t] = await Promise.all([
    getFormatter(),
    getTranslations('askMu.knowledge'),
  ]);

  return (
    <p
      className={
        'text-muted-foreground flex flex-wrap items-center gap-x-4 text-sm'
      }
    >
      {item.source_url ? (
        <a
          className={
            'hover:text-foreground inline-flex min-h-11 items-center gap-1 underline underline-offset-4'
          }
          data-test={'content-source'}
          href={item.source_url}
          rel={'noopener noreferrer'}
          target={'_blank'}
        >
          <ExternalLink aria-hidden className={'size-3.5'} />

          {t('source')}
        </a>
      ) : null}

      {item.last_reviewed_at ? (
        <span data-test={'content-reviewed'}>
          {t('reviewed', {
            date: format.dateTime(new Date(item.last_reviewed_at), {
              dateStyle: 'medium',
            }),
          })}
        </span>
      ) : null}
    </p>
  );
}

export async function LanguageSwitch({
  params,
  path,
}: {
  params: ContentParams;
  path: string;
}) {
  const t = await getTranslations('askMu.knowledge');

  return (
    <nav
      aria-label={t('language')}
      className={'bg-secondary flex w-fit gap-1 rounded-xl p-1'}
    >
      {(['en', 'bn'] as const).map((lang) => (
        <Link
          aria-current={params.lang === lang ? 'true' : undefined}
          className={cn(
            'flex h-11 items-center rounded-lg px-4 text-sm font-medium transition-colors',
            params.lang === lang
              ? 'bg-card text-primary'
              : 'text-muted-foreground hover:text-foreground',
          )}
          data-test={`content-lang-${lang}`}
          href={contentHref(path, params, { lang })}
          key={lang}
          lang={lang}
        >
          {t(`languages.${lang}`)}
        </Link>
      ))}
    </nav>
  );
}

export function ContentEmpty() {
  return (
    <div
      className={'flex flex-col items-start gap-2 py-8'}
      data-test={'content-empty'}
    >
      <p className={'text-lg font-semibold'}>
        <Trans i18nKey={'askMu.knowledge.empty'} />
      </p>

      <p className={'text-muted-foreground'}>
        <Trans i18nKey={'askMu.knowledge.emptyHint'} />
      </p>

      <a
        className={
          'inline-flex min-h-11 items-center gap-1 text-sm underline underline-offset-4'
        }
        href={UNIVERSITY_CONTACT}
        rel={'noopener noreferrer'}
        target={'_blank'}
      >
        <ExternalLink aria-hidden className={'size-3.5'} />

        <Trans i18nKey={'askMu.knowledge.universityContact'} />
      </a>
    </div>
  );
}
