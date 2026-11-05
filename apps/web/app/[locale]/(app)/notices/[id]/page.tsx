import Link from 'next/link';
import { notFound } from 'next/navigation';

import { ArrowLeft, ExternalLink, FileText, TriangleAlert } from 'lucide-react';
import { getFormatter, getTranslations } from 'next-intl/server';

import { Button } from '@kit/ui/button';
import { Trans } from '@kit/ui/trans';

import pathsConfig from '~/config/paths.config';

import { TrustLabel } from '../_components/trust-label';
import { loadNotice, loadNoticeSources } from '../_lib/server/notices.loader';

type Props = { params: Promise<{ id: string }> };

export const generateMetadata = async ({ params }: Props) => {
  const notice = await loadNotice((await params).id);

  return { title: notice?.title };
};

async function NoticePage({ params }: Props) {
  const { id } = await params;
  const notice = await loadNotice(id);

  if (!notice) {
    notFound();
  }

  const [sources, format, t] = await Promise.all([
    loadNoticeSources(notice.id),
    getFormatter(),
    getTranslations('askMu'),
  ]);

  const date = notice.published_at ? new Date(notice.published_at) : null;

  return (
    <article
      className={'mx-auto flex w-full max-w-2xl flex-col gap-6 px-4 py-6'}
    >
      <Link
        className={
          'text-muted-foreground hover:text-foreground inline-flex w-fit items-center gap-1 text-sm'
        }
        href={pathsConfig.app.notices}
      >
        <ArrowLeft aria-hidden className={'size-4'} />

        <Trans i18nKey={'askMu.notices.back'} />
      </Link>

      <header className={'flex flex-col gap-3'}>
        <div className={'flex flex-wrap items-center gap-2'}>
          <TrustLabel trust={notice.trust} />

          <span className={'text-muted-foreground text-sm'}>
            <Trans i18nKey={`askMu.notices.categories.${notice.category}`} />
          </span>
        </div>

        <h1
          className={
            'text-3xl leading-snug font-bold font-stretch-semi-condensed md:text-4xl'
          }
          data-test={'notice-title'}
        >
          {notice.title}
        </h1>

        <p className={'text-muted-foreground text-sm'}>
          {date ? (
            <time dateTime={date.toISOString()}>
              {format.dateTime(date, { dateStyle: 'full' })}
            </time>
          ) : null}
        </p>

        <p className={'text-sm'} data-test={'notice-audience'}>
          {notice.department
            ? t(`departments.${notice.department}`)
            : t('notices.forEveryone')}
          {notice.batch
            ? `, ${t('notices.forBatch', { batch: notice.batch })}`
            : ''}
        </p>
      </header>

      {notice.trust === 'unverified' ? (
        <p
          className={
            'border-unverified bg-unverified-surface text-unverified flex gap-2 rounded-xl border border-dashed p-3 text-sm'
          }
          data-test={'notice-unverified-warning'}
        >
          <TriangleAlert aria-hidden className={'mt-0.5 size-4 shrink-0'} />

          <Trans i18nKey={'askMu.notices.trust.unverifiedHint'} />
        </p>
      ) : null}

      {notice.body ? (
        <p className={'text-lg leading-relaxed whitespace-pre-line'}>
          {notice.body}
        </p>
      ) : null}

      {notice.attachment_url || notice.original_url ? (
        <div className={'flex flex-wrap gap-3'}>
          {notice.attachment_url ? (
            <Button
              data-test={'notice-file'}
              nativeButton={false}
              render={
                <a
                  href={notice.attachment_url}
                  rel={'noopener noreferrer'}
                  target={'_blank'}
                />
              }
            >
              <FileText aria-hidden className={'size-4'} />

              <Trans i18nKey={'askMu.notices.openFile'} />
            </Button>
          ) : null}

          {notice.original_url ? (
            <Button
              data-test={'notice-original'}
              nativeButton={false}
              render={
                <a
                  href={notice.original_url}
                  rel={'noopener noreferrer'}
                  target={'_blank'}
                />
              }
              variant={'outline'}
            >
              <ExternalLink aria-hidden className={'size-4'} />

              <Trans i18nKey={'askMu.notices.openOriginal'} />
            </Button>
          ) : null}
        </div>
      ) : null}

      <footer className={'flex flex-col gap-2 border-t pt-4 text-sm'}>
        <h2 className={'font-semibold'}>
          <Trans i18nKey={'askMu.notices.sources'} />
        </h2>

        <ul
          className={'text-muted-foreground flex flex-col gap-1'}
          data-test={'notice-sources'}
        >
          {sources.map((source) => (
            <li key={`${source.kind}-${source.name}`}>
              {source.name}

              {', '}

              {t('notices.collected', {
                date: format.dateTime(new Date(source.collected_at), {
                  dateStyle: 'medium',
                }),
              })}
            </li>
          ))}
        </ul>

        {notice.created_by_role ? (
          <p className={'text-muted-foreground'} data-test={'notice-added-by'}>
            {t('notices.addedBy', {
              role: t(`roles.${notice.created_by_role}`),
            })}
          </p>
        ) : null}
      </footer>
    </article>
  );
}

export default NoticePage;
