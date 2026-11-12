import { ExternalLink, FileText, Globe, MessageCircle } from 'lucide-react';
import { getFormatter, getTranslations } from 'next-intl/server';

import { cn } from '@kit/ui/utils';

import {
  canVerifyNotices,
  loadOptionalProfile,
} from '~/lib/server/ask-mu-profile';

import {
  BUTTON_SECONDARY,
  CARD,
  EYEBROW,
  HINT,
  ICON,
  LIST,
  QuietBadge,
  WarnBanner,
} from '../../_components/ui';
import { NoticeReviewButtons } from '../../home/review/_components/notice-review-buttons';
import {
  NoticeDetail as Notice,
  loadNoticeSources,
} from '../_lib/server/notices.loader';
import { audience } from './notice-feed';
import { TrustLabel } from './trust-label';

export async function NoticeDetail({ notice }: { notice: Notice }) {
  const [sources, format, t, departments, viewer] = await Promise.all([
    loadNoticeSources(notice.id),
    getFormatter(),
    getTranslations('askMu.notices'),
    getTranslations('askMu.departments'),
    notice.trust === 'unverified' ? loadOptionalProfile() : null,
  ]);

  // Who may verify it, for showing the button; ask_mu_verify_notice decides for real
  const canVerify =
    viewer !== null &&
    canVerifyNotices(viewer) &&
    (viewer.role !== 'teacher' || viewer.department === notice.department);

  const date = notice.published_at ? new Date(notice.published_at) : null;
  const fullDate = date ? format.dateTime(date, { dateStyle: 'long' }) : null;

  const who = audience(
    t,
    notice,
    notice.department ? departments(notice.department) : undefined,
  );

  return (
    <article
      className={
        'mx-auto flex w-full max-w-[760px] flex-col gap-3.5 p-4 md:px-8 md:py-6 lg:max-w-none lg:px-6 lg:py-5'
      }
    >
      {notice.trust === 'unverified' ? (
        <WarnBanner data-test={'notice-unverified-warning'}>
          {t('trust.unverifiedHint')}
        </WarnBanner>
      ) : null}

      <div className={'flex flex-wrap items-center gap-1.5'}>
        <TrustLabel trust={notice.trust} />
        <QuietBadge>{t(`categories.${notice.category}`)}</QuietBadge>
      </div>

      <h2
        className={
          'text-[22px] leading-[30px] font-[650] text-balance wrap-anywhere'
        }
        data-test={'notice-title'}
      >
        {notice.title}
      </h2>

      <p className={HINT} data-test={'notice-audience'}>
        {date ? <time dateTime={date.toISOString()}>{fullDate}</time> : null}
        {date ? ' · ' : null}
        {who}
      </p>

      {notice.body ? (
        <p
          className={
            'text-base leading-[26px] wrap-anywhere whitespace-pre-line'
          }
        >
          {notice.body}
        </p>
      ) : null}

      {notice.attachment_url ? (
        <FileCard
          date={fullDate}
          label={t('openFile')}
          title={t('file', { type: fileType(notice.attachment_url) })}
          url={notice.attachment_url}
        />
      ) : null}

      {canVerify ? <NoticeReviewButtons id={notice.id} onDetail /> : null}

      {notice.original_url ? (
        <a
          className={BUTTON_SECONDARY}
          data-test={'notice-original'}
          href={notice.original_url}
          rel={'noopener noreferrer'}
          target={'_blank'}
        >
          <ExternalLink {...ICON} className={'size-5'} />
          {t('openOriginal')}
        </a>
      ) : null}

      <h3 className={cn(EYEBROW, 'pt-1')}>{t('sources')}</h3>

      <ul className={LIST} data-test={'notice-sources'}>
        {sources.map((source) => {
          const Icon = source.kind === 'website' ? Globe : MessageCircle;

          return (
            <li
              className={
                'border-line flex min-h-14 items-center gap-3 border-t px-4 py-2 first:border-t-0'
              }
              key={`${source.kind}-${source.name}`}
            >
              <span
                className={
                  'bg-surface-sunken grid size-11 shrink-0 place-items-center rounded-full'
                }
              >
                <Icon {...ICON} className={'size-5'} />
              </span>

              <span className={'min-w-0 flex-1'}>
                <span
                  className={'block text-[15px] leading-[22px] font-semibold'}
                >
                  {source.name}
                </span>

                <span className={cn(HINT, 'block')}>
                  {t('collected', {
                    date: format.dateTime(new Date(source.collected_at), {
                      dateStyle: 'medium',
                    }),
                  })}
                </span>
              </span>
            </li>
          );
        })}
      </ul>

      {notice.created_by_role ? (
        <p className={HINT} data-test={'notice-added-by'}>
          <AddedBy role={notice.created_by_role} />
        </p>
      ) : null}
    </article>
  );
}

async function AddedBy({ role }: { role: string }) {
  const t = await getTranslations('askMu');

  return t('notices.addedBy', { role: t(`roles.${role}`) });
}

// The website stores files under random names, so the card names the file by its type
function FileCard({
  url,
  title,
  date,
  label,
}: {
  url: string;
  title: string;
  date: string | null;
  label: string;
}) {
  return (
    <div className={cn(CARD, 'flex items-center gap-3 px-3.5 py-3')}>
      <span
        className={
          'bg-surface-sunken text-stamp-ink grid size-11 shrink-0 place-items-center rounded-[8px]'
        }
      >
        <FileText {...ICON} className={'size-5'} />
      </span>

      <span className={'min-w-0 flex-1'}>
        <span
          className={'block truncate text-[15px] leading-[22px] font-semibold'}
        >
          {title}
        </span>

        {date ? <span className={cn(HINT, 'block')}>{date}</span> : null}
      </span>

      <a
        className={
          'border-line-strong bg-surface-raised text-ink inline-flex min-h-10 shrink-0 items-center rounded-[8px] border px-4 text-sm leading-5 font-semibold'
        }
        data-test={'notice-file'}
        href={url}
        rel={'noopener noreferrer'}
        target={'_blank'}
      >
        {label}
      </a>
    </div>
  );
}

// From the address: a forwarded photo is not a PDF. No extension: plain "File".
function fileType(url: string) {
  const name = url.split(/[?#]/)[0]!.split('/').pop() ?? '';
  const type = name.includes('.') ? name.split('.').pop()! : '';

  return /^[a-z0-9]{2,5}$/i.test(type) ? type.toUpperCase() : 'other';
}
