import { Building2, ExternalLink, Settings } from 'lucide-react';
import { getFormatter, getLocale, getTranslations } from 'next-intl/server';

import { cn } from '@kit/ui/utils';

import { LinkedText } from '../../_components/linked-text';
import { Seal } from '../../_components/seal';
import {
  CARD,
  ChipNav,
  EmptyState,
  ICON,
  LINK,
  WarnBanner,
} from '../../_components/ui';
import { localized } from '../_lib/content-params';
import { ContentItem, loadContent } from '../_lib/server/content.loader';

const UNIVERSITY_CONTACT = 'https://metrouni.edu.bd/sites/university/contact';

/**
 * Approved rows of one kind, one topic at a time: a chip per topic, in the order of
 * `topics`, the first open by default. Rows with no topic, or a topic not listed, share a
 * last chip, so a new topic can never hide a row. Each row is an answer card.
 */
export async function ContentSections({
  kind,
  path,
  topic,
  topics,
}: {
  kind: 'admission' | 'service';
  path: string;
  topic?: string;
  topics: string[];
}) {
  const [items, locale, t] = await Promise.all([
    loadContent(kind),
    getLocale(),
    getTranslations('askMu.knowledge'),
  ]);

  if (items.length === 0) {
    return <ContentEmpty />;
  }

  const groups = [...topics, 'other']
    .map((key) => ({
      key,
      rows: items.filter((item) =>
        key === 'other'
          ? !topics.includes(item.topic ?? '')
          : item.topic === key,
      ),
    }))
    .filter(({ rows }) => rows.length > 0);

  const open = groups.find(({ key }) => key === topic) ?? groups[0]!;

  return (
    <>
      <ChipNav
        chips={groups.map((group, index) => ({
          key: `topic-${group.key}`,
          href: index === 0 ? path : `${path}?topic=${group.key}`,
          label: t(`topics.${group.key}`),
          current: group === open,
        }))}
        label={t('topicsLabel')}
      />

      {open.rows.map((item) => (
        <ContentCard item={item} key={item.key} locale={locale} />
      ))}
    </>
  );
}

function ContentCard({ item, locale }: { item: ContentItem; locale: string }) {
  const { title, titleLang, body, bodyLang } = localized(item, locale);

  return (
    <article className={CARD} data-test={'content-row'}>
      <div className={'flex flex-col gap-2 p-4'}>
        <h2
          className={'text-lg leading-[26px] font-semibold text-balance'}
          lang={titleLang}
        >
          {title}
        </h2>

        <ContentWarning item={item} />

        <ContentText lang={bodyLang} text={body} />
      </div>

      {item.office || item.contact ? (
        <div
          className={
            'bg-surface-sunken flex items-center gap-3 px-4 py-3 text-sm leading-[22px]'
          }
        >
          <Building2 {...ICON} className={'size-5 shrink-0'} />

          <div className={'min-w-0 wrap-anywhere'}>
            {item.office ? (
              <b className={'block font-semibold'} data-test={'content-office'}>
                {item.office}
              </b>
            ) : null}

            {item.contact ? (
              <span data-test={'content-contact'}>
                <LinkedText text={item.contact} />
              </span>
            ) : null}
          </div>
        </div>
      ) : null}

      <ContentSource
        className={'border-line justify-between border-t px-4 py-2'}
        item={item}
      />
    </article>
  );
}

export function ContentText({
  lang,
  text,
  className,
}: {
  lang: string;
  text: string;
  className?: string;
}) {
  return (
    <p
      className={cn(
        'leading-[26px] wrap-anywhere whitespace-pre-line',
        className,
      )}
      lang={lang}
    >
      <LinkedText text={text} />
    </p>
  );
}

export async function ContentWarning({ item }: { item: ContentItem }) {
  if (!item.needs_review) {
    return null;
  }

  const t = await getTranslations('askMu.knowledge');

  return (
    <WarnBanner data-test={'content-warning'}>
      {t('changed')}{' '}
      <a
        className={'font-semibold underline underline-offset-4'}
        href={item.source_url ?? undefined}
        rel={'noopener noreferrer'}
        target={'_blank'}
      >
        {t('checkSource')}
      </a>
    </WarnBanner>
  );
}

/** The source page and the reviewed date, with the red seal: the card's footer. */
export async function ContentSource({
  item,
  className,
}: {
  item: ContentItem;
  className?: string;
}) {
  const [format, t] = await Promise.all([
    getFormatter(),
    getTranslations('askMu.knowledge'),
  ]);

  return (
    <div
      className={cn('flex flex-wrap items-center gap-x-3 gap-y-1', className)}
    >
      {item.source_url ? (
        <a
          className={LINK}
          data-test={'content-source'}
          href={item.source_url}
          rel={'noopener noreferrer'}
          target={'_blank'}
        >
          <ExternalLink {...ICON} className={'size-4'} />
          {t('source')}
        </a>
      ) : null}

      {item.last_reviewed_at ? (
        <span
          className={
            'text-ink-muted inline-flex items-center gap-1.5 text-xs leading-4 font-medium'
          }
          data-test={'content-reviewed'}
        >
          {item.auto_approved ? (
            <Settings {...ICON} className={'size-3.5'} />
          ) : (
            <Seal />
          )}
          {t(item.auto_approved ? 'approvedAuto' : 'reviewed', {
            date: format.dateTime(new Date(item.last_reviewed_at), {
              dateStyle: 'medium',
            }),
          })}
        </span>
      ) : null}
    </div>
  );
}

export async function ContentEmpty() {
  const t = await getTranslations('askMu.knowledge');

  return (
    <EmptyState
      data-test={'content-empty'}
      text={t('emptyHint')}
      title={t('empty')}
    >
      <a
        className={LINK}
        href={UNIVERSITY_CONTACT}
        rel={'noopener noreferrer'}
        target={'_blank'}
      >
        <ExternalLink {...ICON} className={'size-4'} />
        {t('universityContact')}
      </a>
    </EmptyState>
  );
}
