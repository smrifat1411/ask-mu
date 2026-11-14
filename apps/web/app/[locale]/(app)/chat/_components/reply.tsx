'use client';

import { Fragment, useEffect, useState } from 'react';

import {
  Bell,
  Building2,
  Check,
  ChevronRight,
  ExternalLink,
  FileText,
  GraduationCap,
  Search,
  Settings,
  ThumbsDown,
  ThumbsUp,
  TriangleAlert,
} from 'lucide-react';
import { useAction } from 'next-safe-action/hooks';

import { Link } from '@kit/i18n/navigation';
import { cn } from '@kit/ui/utils';

import { DoelLottie, DoelMark } from '~/components/doel';
import pathsConfig from '~/config/paths.config';

import { LinkedText } from '../../_components/linked-text';
import { Seal } from '../../_components/seal';
import { Sheet } from '../../_components/sheet';
import { BUTTON_PRIMARY, HINT, TEXTAREA } from '../../_components/ui';
import { Language } from '../_lib/chat.schema';
import { linesOf, shownPositions } from '../_lib/lines';
import {
  ChatAnswer,
  ChatLink,
  ChatNotice,
  ChatReply,
  LANGUAGE_TAGS,
  REPLIES,
  leadOf,
} from '../_lib/replies';
import {
  helpfulAction,
  reportAnswerAction,
} from '../_lib/server/server-actions';

const CARD =
  'border-line bg-surface-raised shadow-elev-1 overflow-hidden rounded-[14px] border';

const LINK =
  'text-brand inline-flex min-h-9 items-center gap-1 text-[13px] leading-[18px] font-semibold transition-transform duration-[120ms] active:scale-[.94]';

// Press feedback for a row or card that opens something
const PRESS = 'transition-transform duration-[120ms] active:scale-[.97]';

// Into a page from an answer: the page slides in (see shadcn-ui.css, view transitions)
const FORWARD = ['nav-forward'];

const BUBBLE =
  'bg-surface-raised shadow-elev-1 self-start rounded-[22px] rounded-bl-[6px] px-3.5 py-2.5 leading-[26px] wrap-anywhere whitespace-pre-line';

const ICON = { 'aria-hidden': true, strokeWidth: 1.75 } as const;

/**
 * Doel beside every reply, beside its first line: still, the thinking loop while one is on
 * its way, or a shrug once when it is not sure.
 */
function Avatar({ mood }: { mood?: 'think' | 'empty' }) {
  return (
    <span
      aria-hidden
      className={
        'bg-mascot-plate animate-pop grid size-7 shrink-0 place-items-center overflow-hidden rounded-full'
      }
    >
      {mood ? (
        <DoelLottie className={'size-7'} mood={mood} />
      ) : (
        <DoelMark className={'size-[26px]'} />
      )}
    </span>
  );
}

/** A reply's parts rise in one after another, each from the motion tokens' 320 ms. */
const STAGGER =
  '[&>*]:animate-rise-slow [&>*:nth-child(2)]:[animation-delay:90ms] [&>*:nth-child(3)]:[animation-delay:180ms] [&>*:nth-child(n+4)]:[animation-delay:270ms]';

function BotMessage({
  mood,
  children,
  ...props
}: React.PropsWithChildren<
  { mood?: 'think' | 'empty' } & React.ComponentProps<'div'>
>) {
  return (
    <div className={'flex items-start gap-2'} {...props}>
      <Avatar mood={mood} />

      <div
        className={cn(
          'flex max-w-[calc(100%-36px)] min-w-0 flex-1 flex-col gap-2',
          STAGGER,
        )}
      >
        {children}
      </div>
    </div>
  );
}

// A reply that takes this long gets a word, so the wait does not look like a hang
const SLOW_MS = 4000;

export function PendingReply({
  label,
  slowLabel,
}: {
  label: string;
  slowLabel: string;
}) {
  const [slow, setSlow] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => setSlow(true), SLOW_MS);

    return () => clearTimeout(timer);
  }, []);

  return (
    <BotMessage data-test={'chat-pending'} mood={'think'}>
      <div
        aria-label={slow ? slowLabel : label}
        className={cn(BUBBLE, 'flex items-center gap-2.5')}
        role={'img'}
      >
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

        {slow ? (
          <span
            className={
              'text-ink-muted animate-rise-slow text-[13px] leading-[18px] font-medium'
            }
            data-test={'chat-slow'}
          >
            {slowLabel}
          </span>
        ) : null}
      </div>
    </BotMessage>
  );
}

/**
 * The words fade in one after another, all within about half a second, so a long reply is
 * never held back. The live region reads the whole reply at once.
 */
function RevealText({ text }: { text: string }) {
  const parts = text.split(/(\s+)/);
  const step = Math.min(28, 960 / Math.max(1, parts.length));

  return parts.map((part, index) =>
    /^\s*$/.test(part) ? (
      part
    ) : (
      <span
        className={'animate-word'}
        key={index}
        style={{ animationDelay: `${Math.round((index / 2) * step)}ms` }}
      >
        {part}
      </span>
    ),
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

  const lead = leadOf(reply);

  // Doel shrugs once at a reply that is not sure, in any of the three styles
  const doubtful = [labels.unsure, labels.notYet, labels.bus].includes(
    reply.text ?? '',
  );

  return (
    <BotMessage
      data-language={reply.language}
      data-test={'chat-reply'}
      lang={LANGUAGE_TAGS[reply.language]}
      mood={doubtful ? 'empty' : undefined}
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
          <RevealText text={reply.text} />
        </p>
      ) : lead ? (
        <p className={BUBBLE} data-test={'chat-lead'}>
          <RevealText text={lead} />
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
              transitionTypes={FORWARD}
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
              className={cn(
                'border-line active:bg-brand-soft flex min-h-12 items-center gap-3 border-t px-4 text-left text-[15px] leading-[22px] font-medium',
                PRESS,
              )}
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

  const className = cn(
    'border-line flex min-h-14 items-center gap-3 px-4 py-2',
    href !== undefined && cn('active:bg-brand-soft', PRESS),
  );

  return (
    <li className={'border-line border-t first:border-t-0'} {...props}>
      {href === undefined ? (
        <div className={className}>{inner}</div>
      ) : href.startsWith('/') ? (
        <Link className={className} href={href} transitionTypes={FORWARD}>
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
          <CountUp language={reply.language} value={reply.count!} />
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
              transitionTypes={FORWARD}
            >
              <ChevronRight {...ICON} className={'size-4'} />
              {label}
            </Link>
          ))}
        </div>
      ) : null}
    </article>
  );
}

const BANGLA_ZERO = 0x09e6;

/**
 * The count rolls up from zero in the reply's own digits, then rests on the server's text.
 * Under reduced motion it shows the number at once.
 */
function CountUp({ value, language }: { value: string; language: Language }) {
  const [shown, setShown] = useState<string | null>(null);

  useEffect(() => {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
      return;
    }

    const end = Number(
      value.replace(/[০-৯]/g, (digit) =>
        String(digit.charCodeAt(0) - BANGLA_ZERO),
      ),
    );

    if (!Number.isFinite(end)) {
      return;
    }

    const format = new Intl.NumberFormat(
      language === 'bangla' ? 'bn-BD' : 'en-GB',
    );
    const start = performance.now();
    let frame = 0;

    const tick = (now: number) => {
      const done = Math.min(1, (now - start) / 600);

      setShown(
        done < 1
          ? format.format(Math.round(end * (1 - (1 - done) ** 3)))
          : null,
      );

      if (done < 1) {
        frame = requestAnimationFrame(tick);
      }
    };

    frame = requestAnimationFrame(tick);

    return () => cancelAnimationFrame(frame);
  }, [value, language]);

  return shown ?? value;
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
      className={cn(
        'border-line bg-surface-raised active:bg-brand-soft grid grid-cols-[40px_1fr] gap-3 rounded-[14px] border px-3 py-2.5',
        PRESS,
      )}
      data-test={'chat-notice'}
      href={`${pathsConfig.app.notices}/${notice.id}`}
      transitionTypes={FORWARD}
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
  const lines = linesOf(answer.text);
  const shown = shownPositions(lines, answer.lines);
  const picked = new Set(answer.lines);
  const rest = lines.length - shown.length;

  return (
    <article className={CARD} data-test={'chat-answer'}>
      <div className={'flex flex-col gap-2 p-4'}>
        <h2
          className={
            'text-ink-muted flex items-start gap-1.5 text-[13px] leading-[18px] font-semibold'
          }
          lang={answer.lang}
        >
          <FileText {...ICON} className={'mt-px size-3.5 shrink-0'} />
          <span className={'min-w-0 wrap-anywhere'}>{answer.title}</span>
        </h2>

        {answer.onlyIn ? (
          <p
            className={'text-ink-muted text-sm leading-[22px]'}
            data-test={'chat-only-in'}
          >
            {answer.onlyIn === 'en' ? labels.onlyEn : labels.onlyBn}
          </p>
        ) : null}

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

        {shown.length > 0 ? (
          <div
            className={'flex flex-col gap-1'}
            data-test={'chat-answer-lines'}
            lang={answer.lang}
          >
            {shown.map((position) => (
              <p
                className={
                  picked.has(position)
                    ? cn(
                        'leading-[26px] wrap-anywhere',
                        // A bullet's own lines wrap under its text, not under the dot
                        lines[position]!.bullet && 'pl-[1em] -indent-[1em]',
                      )
                    : 'text-ink-muted mt-1 text-sm leading-[22px] wrap-anywhere'
                }
                key={position}
              >
                <LinkedText text={lines[position]!.text} />
              </p>
            ))}
          </div>
        ) : (
          <p
            className={'leading-[26px] wrap-anywhere whitespace-pre-line'}
            data-test={'chat-answer-text'}
            lang={answer.lang}
          >
            <LinkedText text={answer.text} />
          </p>
        )}
      </div>

      {shown.length > 0 ? (
        <details
          className={'group border-line border-t'}
          data-test={'chat-full-answer'}
        >
          <summary
            className={
              'text-brand flex min-h-12 cursor-pointer list-none items-center gap-2 px-4 text-sm leading-5 font-semibold [&::-webkit-details-marker]:hidden'
            }
          >
            <ChevronRight
              {...ICON}
              className={
                'size-4 shrink-0 transition-transform duration-200 group-open:rotate-90 motion-reduce:transition-none'
              }
            />
            {labels.fullAnswer}
            <span className={'text-ink-muted ml-auto text-[13px] font-medium'}>
              {labels.moreLines.replace(
                '{count}',
                new Intl.NumberFormat(
                  language === 'bangla' ? 'bn-BD' : 'en-US',
                ).format(rest),
              )}
            </span>
          </summary>

          <p
            className={
              'px-4 pb-3 text-[15px] leading-6 wrap-anywhere whitespace-pre-line'
            }
            data-test={'chat-answer-text'}
            lang={answer.lang}
          >
            <MarkedText picked={picked} text={answer.text} />
          </p>
        </details>
      ) : null}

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
        {answer.page ? (
          <Link
            className={LINK}
            data-test={'chat-open-page'}
            href={answer.page}
            transitionTypes={FORWARD}
          >
            <ChevronRight {...ICON} className={'size-4'} />
            {answer.page === pathsConfig.app.admission
              ? labels.openAdmission
              : labels.openServices}
          </Link>
        ) : null}

        {answer.sourceUrl ? (
          <a
            className={LINK}
            data-test={'chat-source'}
            href={answer.sourceUrl}
            rel={'noopener noreferrer'}
            target={'_blank'}
          >
            {answer.sourceLabel ? (
              <FileText {...ICON} className={'size-4'} />
            ) : (
              <ExternalLink {...ICON} className={'size-4'} />
            )}
            {answer.sourceLabel ?? labels.source}
          </a>
        ) : null}

        <span
          className={
            'text-ink-muted inline-flex items-center gap-1.5 text-xs leading-4 font-medium'
          }
          data-test={'chat-reviewed'}
        >
          {answer.auto ? (
            <Settings {...ICON} className={'size-3.5'} />
          ) : (
            <Seal />
          )}
          {answer.auto ? labels.approvedAuto : labels.reviewed}{' '}
          {answer.reviewed}
        </span>

        <Helpful answer={answer} language={language} question={question} />
      </div>
    </article>
  );
}

/** The whole answer, with the lines shown first marked, so the reader sees where they sit. */
function MarkedText({ text, picked }: { text: string; picked: Set<number> }) {
  let position = -1;

  return text.split('\n').map((line, index) => {
    const at = line.trim() ? ++position : null;
    const content = <LinkedText text={line} />;

    return (
      <Fragment key={index}>
        {index > 0 ? '\n' : null}
        {at !== null && picked.has(at) ? (
          <mark
            className={
              'bg-brand-soft text-ink -mx-1 rounded-[4px] [box-decoration-break:clone] px-1'
            }
          >
            {content}
          </mark>
        ) : (
          content
        )}
      </Fragment>
    );
  });
}

const VOTE =
  'text-ink-muted hover:bg-brand-soft hover:text-brand grid size-10 place-items-center rounded-full transition-transform duration-[120ms] active:scale-90 disabled:opacity-50 motion-reduce:transition-none motion-reduce:active:scale-100';

const CHOICE =
  'border-line has-checked:border-brand has-checked:bg-brand-soft flex min-h-12 cursor-pointer items-center gap-3 rounded-[8px] border px-3.5 text-[15px] leading-5 font-medium';

const REASONS = ['missed', 'wrong'] as const;

/**
 * Helpful? under an answer (Batch 19c). 👍 is only counted. 👎 asks what went wrong, and
 * the question is kept, masked, for the admin's To do.
 */
function Helpful({
  answer,
  language,
  question,
}: {
  answer: ChatAnswer;
  language: Language;
  question: string;
}) {
  const labels = REPLIES[language];
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState<(typeof REASONS)[number]>('missed');
  const up = useAction(helpfulAction);
  const down = useAction(reportAnswerAction, {
    onSuccess: ({ data }) => setOpen(!data?.saved),
  });

  const thanked = up.result.data?.saved;
  const sent = down.result.data?.saved;
  const failed = [up, down].some(
    (vote) => vote.hasErrored || vote.result.data?.saved === false,
  );

  return (
    <>
      {thanked || sent ? (
        <span
          className={
            'text-ink-muted ml-auto inline-flex min-h-10 items-center gap-1 text-[13px] leading-[18px] font-semibold'
          }
          data-test={'chat-helpful-done'}
          role={'status'}
        >
          {thanked ? <Check {...ICON} className={'size-4'} /> : null}
          {thanked ? labels.thanksVote : labels.sentVote}
        </span>
      ) : (
        <span
          className={
            'text-ink-muted ml-auto inline-flex items-center gap-0.5 text-[13px] leading-[18px] font-semibold'
          }
          data-test={'chat-helpful'}
        >
          <span className={'mr-1'}>
            {failed ? labels.reportFailed : labels.helpful}
          </span>

          <button
            aria-label={labels.helpfulYes}
            className={VOTE}
            data-test={'chat-helpful-yes'}
            disabled={up.isPending}
            onClick={() => up.execute({ contentKey: answer.key })}
            type={'button'}
          >
            <ThumbsUp {...ICON} className={'size-5'} />
          </button>

          <button
            aria-label={labels.helpfulNo}
            className={VOTE}
            data-test={'chat-helpful-no'}
            onClick={() => {
              setReason('missed');
              setOpen(true);
            }}
            type={'button'}
          >
            <ThumbsDown {...ICON} className={'size-5'} />
          </button>
        </span>
      )}

      <Sheet
        closeLabel={labels.close}
        data-test={'chat-not-helpful'}
        onClose={() => setOpen(false)}
        open={open}
        title={labels.nhTitle}
      >
        <form
          className={'flex flex-col gap-3'}
          lang={LANGUAGE_TAGS[language]}
          onSubmit={(event) => {
            event.preventDefault();

            const note = new FormData(event.currentTarget).get('note');

            down.execute({
              message: question,
              answer: answer.text,
              contentKey: answer.key,
              reason,
              note: typeof note === 'string' && note.trim() ? note : undefined,
            });
          }}
        >
          <p className={HINT}>{labels.nhText}</p>

          <div
            aria-label={labels.nhTitle}
            className={'flex flex-col gap-2'}
            role={'radiogroup'}
          >
            {REASONS.map((item) => (
              <label className={CHOICE} key={item}>
                <input
                  checked={reason === item}
                  className={'accent-brand m-0 size-[18px]'}
                  data-test={`chat-not-helpful-${item}`}
                  name={'reason'}
                  onChange={() => setReason(item)}
                  type={'radio'}
                />
                <span>
                  {item === 'missed' ? labels.nhMissed : labels.nhWrong}
                </span>
              </label>
            ))}
          </div>

          <textarea
            aria-label={labels.nhNote}
            className={TEXTAREA}
            data-test={'chat-not-helpful-note'}
            maxLength={500}
            name={'note'}
            placeholder={labels.nhNote}
          />

          {failed ? (
            <p
              className={'text-stamp-ink text-sm leading-[22px]'}
              role={'alert'}
            >
              {labels.reportFailed}
            </p>
          ) : null}

          <button
            className={BUTTON_PRIMARY}
            data-test={'chat-not-helpful-send'}
            disabled={down.isPending}
            type={'submit'}
          >
            {labels.nhSend}
          </button>
        </form>
      </Sheet>
    </>
  );
}
