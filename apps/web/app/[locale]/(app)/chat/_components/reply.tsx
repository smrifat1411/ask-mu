'use client';

import {
  Bell,
  Building2,
  ChevronRight,
  ExternalLink,
  FileText,
  Flag,
  GraduationCap,
  Search,
  TriangleAlert,
} from 'lucide-react';
import { useAction } from 'next-safe-action/hooks';

import { Link } from '@kit/i18n/navigation';
import { cn } from '@kit/ui/utils';

import { DoelLottie, DoelMark } from '~/components/doel';
import pathsConfig from '~/config/paths.config';

import { LinkedText } from '../../_components/linked-text';
import { Seal } from '../../_components/seal';
import { Language } from '../_lib/chat.schema';
import {
  ChatAnswer,
  ChatLink,
  ChatNotice,
  ChatReply,
  LANGUAGE_TAGS,
  REPLIES,
} from '../_lib/replies';
import { reportAnswerAction } from '../_lib/server/server-actions';

const CARD =
  'border-line bg-surface-raised shadow-elev-1 overflow-hidden rounded-[14px] border';

const LINK =
  'text-brand inline-flex min-h-9 items-center gap-1 text-[13px] leading-[18px] font-semibold';

const BUBBLE =
  'bg-surface-raised shadow-elev-1 self-start rounded-[22px] rounded-bl-[6px] px-3.5 py-2.5 leading-[26px] wrap-anywhere';

const ICON = { 'aria-hidden': true, strokeWidth: 1.75 } as const;

/** Doel beside every reply: still, or the thinking loop while one is on its way. */
function Avatar({ thinking = false }: { thinking?: boolean }) {
  return (
    <span
      aria-hidden
      className={
        'bg-mascot-plate grid size-7 shrink-0 place-items-center overflow-hidden rounded-full'
      }
    >
      {thinking ? (
        <DoelLottie className={'size-7'} mood={'think'} />
      ) : (
        <DoelMark className={'size-[26px]'} />
      )}
    </span>
  );
}

function BotMessage({
  thinking,
  children,
  ...props
}: React.PropsWithChildren<
  { thinking?: boolean } & React.ComponentProps<'div'>
>) {
  return (
    <div className={'animate-rise flex items-end gap-2'} {...props}>
      <Avatar thinking={thinking} />

      <div
        className={'flex max-w-[calc(100%-36px)] min-w-0 flex-1 flex-col gap-2'}
      >
        {children}
      </div>
    </div>
  );
}

export function PendingReply({ label }: { label: string }) {
  return (
    <BotMessage data-test={'chat-pending'} thinking>
      <div aria-label={label} className={BUBBLE} role={'img'}>
        <span className={'inline-flex h-[26px] items-center gap-1'}>
          {[0, 150, 300].map((delay) => (
            <i
              className={
                'bg-ink-muted animate-bounce-dot size-[7px] rounded-full'
              }
              key={delay}
              style={{ animationDelay: `${delay}ms` }}
            />
          ))}
        </span>
      </div>
    </BotMessage>
  );
}

export function Reply({
  question,
  reply,
  onPick,
}: {
  question: string;
  reply: ChatReply;
  onPick: (answer: ChatAnswer) => void;
}) {
  const labels = REPLIES[reply.language];
  const internal = reply.links.filter(({ href }) => href.startsWith('/'));
  const external = reply.links.filter(({ href }) => !href.startsWith('/'));

  // A count or a notices reply carries its one link inside its own block
  const ownLink = reply.count !== null || reply.notices.length > 0;

  const rows = [
    ...(ownLink
      ? []
      : internal.map((link) => <LinkRow key={link.href} link={link} />)),
    reply.contact ? (
      <ListRow
        icon={<Building2 {...ICON} className={'size-5'} />}
        key={'contact'}
        sub={
          <span data-test={'chat-contact'}>
            <LinkedText text={reply.contact} />
          </span>
        }
        title={labels.contact}
      />
    ) : null,
    ...external.map((link) => <LinkRow key={link.href} link={link} />),
  ].filter(Boolean);

  return (
    <BotMessage
      data-language={reply.language}
      data-test={'chat-reply'}
      lang={LANGUAGE_TAGS[reply.language]}
    >
      {reply.count !== null ? (
        <CountCard reply={reply} />
      ) : reply.down ? (
        <div
          className={cn(
            CARD,
            'flex flex-col items-center gap-2 p-4 text-center',
          )}
        >
          <span
            className={
              'bg-mascot-plate grid size-[88px] place-items-center rounded-full'
            }
          >
            <DoelLottie className={'size-[76px]'} mood={'offline'} />
          </span>

          <p className={'text-sm leading-[22px]'} data-test={'chat-text'}>
            {reply.text}
          </p>
        </div>
      ) : reply.text ? (
        <p className={BUBBLE} data-test={'chat-text'}>
          {reply.text}
        </p>
      ) : null}

      {reply.notices.length > 0 ? (
        <>
          <ul className={'flex flex-col gap-2'}>
            {reply.notices.map((notice) => (
              <li key={notice.id}>
                <NoticeCard labels={labels} notice={notice} />
              </li>
            ))}
          </ul>

          {internal.map(({ href, label }) => (
            <Link
              className={LINK}
              data-test={'chat-link'}
              href={href}
              key={href}
            >
              <Bell {...ICON} className={'size-4'} />
              {label}
            </Link>
          ))}
        </>
      ) : null}

      {reply.answers.map((answer) => (
        <AnswerCard
          answer={answer}
          key={answer.key}
          language={reply.language}
          question={question}
        />
      ))}

      {rows.length > 0 ? <ul className={LIST}>{rows}</ul> : null}

      {reply.related.length > 0 ? (
        <section
          className={
            'border-line bg-surface-raised flex flex-col overflow-hidden rounded-[14px] border'
          }
          data-test={'chat-related'}
        >
          <h2
            className={
              'text-ink-muted px-4 pt-2.5 pb-1.5 text-[13px] leading-[18px] font-semibold'
            }
          >
            {labels.related}
          </h2>

          {reply.related.map((answer) => (
            <button
              className={
                'border-line active:bg-brand-soft flex min-h-12 items-center gap-3 border-t px-4 text-left text-[15px] leading-[22px] font-medium'
              }
              data-test={'chat-related-row'}
              key={answer.key}
              lang={answer.lang}
              onClick={() => onPick(answer)}
              type={'button'}
            >
              <FileText {...ICON} className={'size-5 shrink-0'} />
              <span className={'min-w-0 flex-1 wrap-anywhere'}>
                {answer.title}
              </span>
              <ChevronRight {...ICON} className={'size-4 shrink-0'} />
            </button>
          ))}
        </section>
      ) : null}
    </BotMessage>
  );
}

const LIST =
  'border-line bg-surface-raised overflow-hidden rounded-[14px] border';

function ListRow({
  icon,
  title,
  sub,
  trail,
  href,
  ...props
}: {
  icon: React.ReactNode;
  title: React.ReactNode;
  sub?: React.ReactNode;
  trail?: React.ReactNode;
  href?: string;
  'data-test'?: string;
}) {
  const inner = (
    <>
      <span
        className={
          'bg-surface-sunken grid size-11 shrink-0 place-items-center rounded-full'
        }
      >
        {icon}
      </span>

      <span className={'min-w-0 flex-1'}>
        <span className={'block text-[15px] leading-[22px] font-semibold'}>
          {title}
        </span>

        {sub ? (
          <span
            className={
              'text-ink-muted block text-[13px] leading-[18px] wrap-anywhere'
            }
          >
            {sub}
          </span>
        ) : null}
      </span>

      {trail}
    </>
  );

  const className = 'border-line flex min-h-14 items-center gap-3 px-4 py-2';

  return (
    <li className={'border-line border-t first:border-t-0'} {...props}>
      {href === undefined ? (
        <div className={className}>{inner}</div>
      ) : href.startsWith('/') ? (
        <Link className={className} href={href}>
          {inner}
        </Link>
      ) : (
        <a
          className={className}
          href={href}
          rel={'noopener noreferrer'}
          target={'_blank'}
        >
          {inner}
        </a>
      )}
    </li>
  );
}

const LINK_ICONS: Record<string, typeof Bell> = {
  [pathsConfig.app.notices]: Bell,
  [pathsConfig.app.directory]: Search,
  [pathsConfig.app.admission]: GraduationCap,
  [pathsConfig.app.services]: FileText,
};

function LinkRow({ link: { href, label } }: { link: ChatLink }) {
  const internal = href.startsWith('/');
  const Icon = (internal && LINK_ICONS[href]) || Building2;
  const Trail = internal ? ChevronRight : ExternalLink;

  return (
    <ListRow
      data-test={'chat-link'}
      href={href}
      icon={<Icon {...ICON} className={'size-5'} />}
      title={label}
      trail={<Trail {...ICON} className={'size-4 shrink-0'} />}
    />
  );
}

function CountCard({ reply }: { reply: ChatReply }) {
  const labels = REPLIES[reply.language];

  return (
    <article className={CARD}>
      <div className={'flex flex-col gap-2 p-4'}>
        <span
          className={
            'text-stamp text-[56px] leading-[56px] font-bold tracking-[-0.02em] tabular-nums'
          }
          data-test={'chat-number'}
        >
          {reply.count}
        </span>

        <p className={'leading-[26px]'} data-test={'chat-text'}>
          {reply.text}
        </p>

        <p className={'text-ink-muted text-[13px] leading-[18px]'}>
          {labels.directoryNote}
        </p>
      </div>

      {reply.links.length > 0 ? (
        <div className={'border-line border-t px-4 py-2'}>
          {reply.links.map(({ href, label }) => (
            <Link
              className={LINK}
              data-test={'chat-link'}
              href={href}
              key={href}
            >
              <Search {...ICON} className={'size-4'} />
              {label}
            </Link>
          ))}
        </div>
      ) : null}
    </article>
  );
}

export function TrustBadge({
  unverified,
  labels,
}: {
  unverified: boolean;
  labels: { official: string; unverified: string };
}) {
  return unverified ? (
    <span
      className={
        'bg-unverified-surface text-unverified inline-flex min-h-6 items-center gap-1 rounded-full px-2.5 text-xs leading-4 font-semibold tracking-[0.01em] whitespace-nowrap'
      }
    >
      <TriangleAlert {...ICON} className={'size-3.5'} />
      {labels.unverified}
    </span>
  ) : (
    <span
      className={
        'border-line bg-surface-raised text-ink inline-flex min-h-6 items-center gap-1 rounded-full border px-2.5 text-xs leading-4 font-semibold tracking-[0.01em] whitespace-nowrap'
      }
    >
      <Seal className={'size-3.5'} />
      {labels.official}
    </span>
  );
}

function NoticeCard({
  notice,
  labels,
}: {
  notice: ChatNotice;
  labels: (typeof REPLIES)[Language];
}) {
  return (
    <Link
      className={
        'border-line bg-surface-raised active:bg-brand-soft grid grid-cols-[40px_1fr] gap-3 rounded-[14px] border px-3 py-2.5'
      }
      data-test={'chat-notice'}
      href={`${pathsConfig.app.notices}/${notice.id}`}
    >
      <span
        className={
          'border-line flex flex-col items-center border-r pt-0.5 pr-3'
        }
      >
        {notice.day ? (
          <>
            <span className={'sr-only'}>{notice.date}</span>
            <b
              aria-hidden
              className={
                'text-stamp text-xl leading-[22px] font-bold tabular-nums'
              }
            >
              {notice.day}
            </b>
            <span
              aria-hidden
              className={
                'text-ink-muted text-[11px] leading-[14px] font-semibold tracking-[0.04em] uppercase'
              }
            >
              {notice.month}
            </span>
          </>
        ) : (
          <span className={'text-ink-muted text-[11px] leading-[14px]'}>
            {labels.undated}
          </span>
        )}
      </span>

      <span className={'flex min-w-0 flex-col gap-1.5'}>
        <span
          className={'text-sm leading-[21px] font-semibold wrap-anywhere'}
          lang={'und'}
        >
          {notice.title}
        </span>

        <span className={'flex flex-wrap items-center gap-1.5'}>
          <TrustBadge labels={labels} unverified={notice.unverified} />
        </span>
      </span>
    </Link>
  );
}

function AnswerCard({
  answer,
  language,
  question,
}: {
  answer: ChatAnswer;
  language: Language;
  question: string;
}) {
  const labels = REPLIES[language];

  return (
    <article className={CARD} data-test={'chat-answer'}>
      <div className={'flex flex-col gap-2 p-4'}>
        <h2
          className={'text-lg leading-[26px] font-semibold text-balance'}
          lang={answer.lang}
        >
          {answer.title}
        </h2>

        {answer.needsReview ? (
          <p
            className={
              'bg-unverified-surface text-unverified flex items-start gap-2 rounded-[8px] px-3 py-2.5 text-sm leading-[22px]'
            }
            data-test={'chat-warning'}
          >
            <TriangleAlert {...ICON} className={'mt-px size-5 shrink-0'} />

            <span>
              {labels.changed}{' '}
              {answer.sourceUrl ? (
                <a
                  className={'font-semibold underline underline-offset-4'}
                  href={answer.sourceUrl}
                  rel={'noopener noreferrer'}
                  target={'_blank'}
                >
                  {labels.checkSource}
                </a>
              ) : null}
            </span>
          </p>
        ) : null}

        <p
          className={'leading-[26px] wrap-anywhere whitespace-pre-line'}
          data-test={'chat-answer-text'}
          lang={answer.lang}
        >
          <LinkedText text={answer.text} />
        </p>
      </div>

      {answer.contact ? (
        <div
          className={
            'bg-surface-sunken flex items-center gap-3 px-4 py-3 text-sm leading-[22px]'
          }
          data-test={'chat-answer-contact'}
        >
          <Building2 {...ICON} className={'size-5 shrink-0'} />

          <div className={'min-w-0 wrap-anywhere'}>
            <b className={'block font-semibold'}>{labels.contact}</b>
            <LinkedText text={answer.contact} />
          </div>
        </div>
      ) : null}

      <div
        className={
          'border-line flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-t px-4 py-2'
        }
      >
        {answer.sourceUrl ? (
          <a
            className={LINK}
            data-test={'chat-source'}
            href={answer.sourceUrl}
            rel={'noopener noreferrer'}
            target={'_blank'}
          >
            <ExternalLink {...ICON} className={'size-4'} />
            {labels.source}
          </a>
        ) : null}

        <span
          className={
            'text-ink-muted inline-flex items-center gap-1.5 text-xs leading-4 font-medium'
          }
          data-test={'chat-reviewed'}
        >
          <Seal />
          {labels.reviewed} {answer.reviewed}
        </span>

        <ReportButton answer={answer} language={language} question={question} />
      </div>
    </article>
  );
}

function ReportButton({
  answer,
  language,
  question,
}: {
  answer: ChatAnswer;
  language: Language;
  question: string;
}) {
  const labels = REPLIES[language];

  const { execute, isPending, result, hasErrored } =
    useAction(reportAnswerAction);

  if (result.data?.saved) {
    return (
      <span
        className={
          'text-ink-muted inline-flex min-h-9 items-center text-[13px] leading-[18px] font-semibold'
        }
        role={'status'}
      >
        {labels.reported}
      </span>
    );
  }

  const failed = hasErrored || result.data?.saved === false;

  return (
    <button
      className={cn(LINK, 'text-stamp-ink disabled:opacity-50')}
      data-test={'chat-report'}
      disabled={isPending}
      onClick={() =>
        execute({
          message: question,
          answer: answer.text,
          contentKey: answer.key,
        })
      }
      type={'button'}
    >
      <Flag {...ICON} className={'size-4'} />
      {failed ? labels.reportFailed : labels.wrong}
    </button>
  );
}
