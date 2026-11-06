'use client';

import { useEffect, useRef, useState } from 'react';

import Link from 'next/link';

import {
  ChevronDown,
  ExternalLink,
  Flag,
  SendHorizontal,
  TriangleAlert,
} from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useAction } from 'next-safe-action/hooks';

import { Button } from '@kit/ui/button';
import { Textarea } from '@kit/ui/textarea';
import { cn } from '@kit/ui/utils';

import { LinkedText } from '../../_components/linked-text';
import { Language, MAX_MESSAGE, messageLength } from '../_lib/chat.schema';
import {
  ChatAnswer,
  ChatReply,
  LANGUAGE_TAGS,
  REPLIES,
  emptyReply,
  styleWithoutModel,
} from '../_lib/replies';
import {
  reportAnswerAction,
  sendMessageAction,
} from '../_lib/server/server-actions';

// The limit stays out of the way until it matters
const SHOW_COUNT_FROM = 400;

// Real topics, one per language style, so the first screen shows all three work
const EXAMPLES = [
  { key: 'fees', lang: 'en' },
  { key: 'eligibility', lang: 'bn' },
  { key: 'library', lang: 'bn-Latn' },
  { key: 'notices', lang: 'bn-Latn' },
] as const;

type Entry =
  | { from: 'person'; text: string }
  | { from: 'assistant'; question: string; reply: ChatReply };

function spokenText(reply: ChatReply) {
  const labels = REPLIES[reply.language];

  return [
    reply.text,
    reply.contact,
    ...reply.notices.map(({ title }) => title),
    ...reply.answers.flatMap((answer) => [
      answer.needsReview ? labels.changed : null,
      answer.text,
    ]),
    reply.related.length > 0 ? labels.related : null,
    ...reply.related.map(({ title }) => title),
  ]
    .filter(Boolean)
    .join(' ');
}

/**
 * History lives in this component only, so it goes when the page does. Answered messages
 * are stored nowhere.
 */
export function Chat() {
  const t = useTranslations('askMu.chat');

  const [entries, setEntries] = useState<Entry[]>([]);
  const [draft, setDraft] = useState('');

  const input = useRef<HTMLTextAreaElement>(null);
  const latest = useRef<HTMLLIElement>(null);

  const replies = entries.filter((entry) => entry.from === 'assistant');
  const lastReply = replies.at(-1)?.reply;

  const { execute, isPending } = useAction(sendMessageAction, {
    onSuccess: ({ data, input: { text } }) => {
      if (data) {
        add(text, data);
      }

      if (data?.refused) {
        setDraft(text);
      }
    },
    onError: ({ input: { text, language } }) => {
      const style = styleWithoutModel(text, language);

      add(text, emptyReply(style, REPLIES[style].offline));
    },
  });

  function add(question: string, reply: ChatReply) {
    setEntries((list) => [...list, { from: 'assistant', question, reply }]);
  }

  function send(text: string) {
    const message = text.trim();

    if (!message || isPending) {
      return;
    }

    setEntries((list) => [...list, { from: 'person', text: message }]);
    setDraft('');
    execute({ text: message, language: lastReply?.language });
  }

  // The start of the newest entry, because a long answer must be read from its top
  useEffect(() => {
    latest.current?.scrollIntoView({ block: 'start' });
  }, [entries.length, isPending]);

  const count = messageLength(draft);

  return (
    <div
      className={
        'flex h-[calc(100dvh-7.5rem-env(safe-area-inset-bottom))] flex-col md:h-[calc(100dvh-3.5rem)]'
      }
    >
      <div
        aria-label={t('history')}
        className={'flex-1 overflow-y-auto overscroll-contain'}
        role={'region'}
        tabIndex={0}
      >
        <div
          className={'mx-auto flex w-full max-w-3xl flex-col gap-5 px-4 py-6'}
        >
          <h1
            className={cn(
              entries.length > 0
                ? 'sr-only'
                : 'text-3xl leading-tight font-bold font-stretch-semi-condensed md:text-4xl',
            )}
          >
            {t('welcome')}
          </h1>

          {entries.length === 0 ? (
            <Welcome onPick={send} />
          ) : (
            <ol className={'flex flex-col gap-4'}>
              {entries.map((entry, index) => (
                <li
                  className={'scroll-mt-4'}
                  key={index}
                  ref={
                    index === entries.length - 1 && !isPending
                      ? latest
                      : undefined
                  }
                >
                  {entry.from === 'person' ? (
                    <PersonMessage text={entry.text} />
                  ) : (
                    <Reply question={entry.question} reply={entry.reply} />
                  )}
                </li>
              ))}

              {isPending ? (
                <li className={'scroll-mt-4'} ref={latest}>
                  <Pending />
                </li>
              ) : null}
            </ol>
          )}
        </div>
      </div>

      <p
        aria-live={'polite'}
        className={'sr-only'}
        data-test={'chat-live'}
        lang={
          lastReply && !isPending
            ? LANGUAGE_TAGS[lastReply.language]
            : undefined
        }
      >
        {isPending ? t('pending') : lastReply ? spokenText(lastReply) : null}
      </p>

      <div className={'bg-background border-t'}>
        <form
          className={'mx-auto flex w-full max-w-3xl flex-col gap-1 px-4 py-3'}
          onSubmit={(event) => {
            event.preventDefault();
            send(draft);
            input.current?.focus();
          }}
        >
          <div className={'flex items-end gap-2'}>
            <label className={'sr-only'} htmlFor={'chat-input'}>
              {t('label')}
            </label>

            <Textarea
              aria-describedby={'chat-count'}
              className={
                'bg-card max-h-40 min-h-11 resize-none rounded-xl px-3.5 md:text-base'
              }
              data-test={'chat-input'}
              enterKeyHint={'send'}
              id={'chat-input'}
              onChange={(event) => setDraft(event.target.value)}
              onKeyDown={(event) => {
                // An input method uses Enter to finish a word, and that must not send
                if (
                  event.key === 'Enter' &&
                  !event.shiftKey &&
                  !event.nativeEvent.isComposing
                ) {
                  event.preventDefault();
                  send(draft);
                }
              }}
              placeholder={t('placeholder')}
              ref={input}
              rows={1}
              value={draft}
            />

            <Button
              aria-label={t('send')}
              className={'size-11 rounded-xl'}
              data-test={'chat-send'}
              disabled={isPending || !draft.trim()}
              size={'icon'}
              type={'submit'}
            >
              <SendHorizontal aria-hidden className={'size-5'} />
            </Button>
          </div>

          <p
            className={cn(
              'text-right text-xs',
              count > MAX_MESSAGE
                ? 'text-destructive font-medium'
                : 'text-muted-foreground',
              count < SHOW_COUNT_FROM && 'sr-only',
            )}
            data-test={'chat-count'}
            id={'chat-count'}
          >
            {t('count', { count, limit: MAX_MESSAGE })}
          </p>
        </form>
      </div>
    </div>
  );
}

function Welcome({ onPick }: { onPick: (text: string) => void }) {
  const t = useTranslations('askMu.chat');

  return (
    <div className={'flex flex-col gap-5'}>
      <p className={'text-muted-foreground'}>{t('tagline')}</p>

      <ul aria-label={t('examples')} className={'flex flex-col gap-2'}>
        {EXAMPLES.map(({ key, lang }) => (
          <li key={key}>
            <button
              className={
                'bg-card hover:bg-accent min-h-11 w-full rounded-xl px-4 py-2.5 text-left transition-colors'
              }
              data-test={'chat-example'}
              lang={lang}
              onClick={() => onPick(t(`example.${key}`))}
              type={'button'}
            >
              {t(`example.${key}`)}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

function PersonMessage({ text }: { text: string }) {
  return (
    <p
      className={
        'bg-primary text-primary-foreground ml-auto w-fit max-w-[85%] rounded-2xl rounded-br-md px-4 py-2.5 wrap-anywhere whitespace-pre-line'
      }
      data-test={'chat-person'}
    >
      {text}
    </p>
  );
}

function Pending() {
  const t = useTranslations('askMu.chat');

  return (
    <div
      aria-label={t('pending')}
      className={
        'bg-card flex w-fit gap-1.5 rounded-2xl rounded-bl-md px-4 py-4'
      }
      data-test={'chat-pending'}
      role={'img'}
    >
      {[0, 150, 300].map((delay) => (
        <span
          className={
            'bg-muted-foreground size-2 rounded-full motion-safe:animate-pulse'
          }
          key={delay}
          style={{ animationDelay: `${delay}ms` }}
        />
      ))}
    </div>
  );
}

function Reply({ question, reply }: { question: string; reply: ChatReply }) {
  const labels = REPLIES[reply.language];

  return (
    <div
      className={'flex max-w-[92%] flex-col gap-2'}
      data-language={reply.language}
      data-test={'chat-reply'}
      lang={LANGUAGE_TAGS[reply.language]}
    >
      {reply.text || reply.contact || reply.notices.length > 0 ? (
        <div
          className={
            'bg-card flex flex-col gap-2 rounded-2xl rounded-bl-md px-4 py-3'
          }
        >
          {reply.text ? (
            <p className={'leading-relaxed'} data-test={'chat-text'}>
              {reply.text}
            </p>
          ) : null}

          {reply.contact ? (
            <p
              className={'wrap-anywhere'}
              data-test={'chat-contact'}
              lang={'en'}
            >
              <LinkedText text={reply.contact} />
            </p>
          ) : null}

          {reply.notices.length > 0 ? (
            <ul className={'flex flex-col'}>
              {reply.notices.map((notice) => (
                <li key={notice.id}>
                  <Link
                    className={
                      'hover:bg-accent -mx-2 flex min-h-11 flex-col justify-center rounded-lg px-2 py-1.5'
                    }
                    data-test={'chat-notice'}
                    href={`/notices/${notice.id}`}
                  >
                    <span className={'font-medium wrap-anywhere'} lang={'und'}>
                      {notice.title}
                    </span>

                    <span className={'text-muted-foreground text-sm'}>
                      {notice.date ?? labels.undated}
                      {notice.unverified ? ` · ${labels.unverified}` : null}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}

      {reply.answers.map((answer) => (
        <Answer
          answer={answer}
          key={answer.key}
          language={reply.language}
          question={question}
        />
      ))}

      {reply.related.length > 0 ? (
        <section className={'flex flex-col gap-2'} data-test={'chat-related'}>
          <p className={'text-muted-foreground text-sm'}>{labels.related}</p>

          {reply.related.map((answer) => (
            <details
              className={'group'}
              data-test={'chat-related-row'}
              key={answer.key}
            >
              <summary
                className={
                  'bg-card flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 rounded-2xl px-4 py-2 font-medium wrap-anywhere'
                }
                lang={answer.lang}
              >
                {answer.title}

                <ChevronDown
                  aria-hidden
                  className={
                    'size-4 shrink-0 transition-transform group-open:rotate-180'
                  }
                />
              </summary>

              <div className={'mt-2'}>
                <Answer
                  answer={answer}
                  language={reply.language}
                  question={question}
                />
              </div>
            </details>
          ))}
        </section>
      ) : null}

      {reply.links.length > 0 ? (
        <ul className={'flex flex-wrap gap-2'}>
          {reply.links.map(({ href, label }) => (
            <li key={href}>
              <ReplyLink href={href} label={label} />
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

function ReplyLink({ href, label }: { href: string; label: string }) {
  const className =
    'bg-secondary text-secondary-foreground hover:bg-accent inline-flex min-h-11 items-center gap-1 rounded-xl px-3 text-sm font-medium';

  if (href.startsWith('/')) {
    return (
      <Link className={className} data-test={'chat-link'} href={href}>
        {label}
      </Link>
    );
  }

  return (
    <a
      className={className}
      data-test={'chat-link'}
      href={href}
      rel={'noopener noreferrer'}
      target={'_blank'}
    >
      <ExternalLink aria-hidden className={'size-3.5'} />

      {label}
    </a>
  );
}

function Answer({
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
    <article
      className={
        'bg-card flex flex-col gap-3 rounded-2xl rounded-bl-md px-4 pt-3 pb-1'
      }
      data-test={'chat-answer'}
    >
      {answer.needsReview ? (
        <p
          className={
            'border-unverified bg-unverified-surface text-unverified flex gap-2 rounded-xl border border-dashed p-3 text-sm'
          }
          data-test={'chat-warning'}
        >
          <TriangleAlert aria-hidden className={'mt-0.5 size-4 shrink-0'} />

          <span>
            {labels.changed}{' '}
            <a
              className={'font-medium underline underline-offset-4'}
              href={answer.sourceUrl ?? undefined}
              rel={'noopener noreferrer'}
              target={'_blank'}
            >
              {labels.checkSource}
            </a>
          </span>
        </p>
      ) : null}

      <p
        className={'leading-relaxed wrap-anywhere whitespace-pre-line'}
        data-test={'chat-answer-text'}
        lang={answer.lang}
      >
        <LinkedText text={answer.text} />
      </p>

      {answer.contact ? (
        <p
          className={'text-sm wrap-anywhere'}
          data-test={'chat-answer-contact'}
        >
          <span className={'text-muted-foreground'}>{labels.contact}: </span>

          <LinkedText text={answer.contact} />
        </p>
      ) : null}

      <div
        className={
          'text-muted-foreground flex flex-wrap items-center gap-x-4 border-t text-sm'
        }
      >
        {answer.sourceUrl ? (
          <a
            className={
              'hover:text-foreground inline-flex min-h-11 items-center gap-1 underline underline-offset-4'
            }
            data-test={'chat-source'}
            href={answer.sourceUrl}
            rel={'noopener noreferrer'}
            target={'_blank'}
          >
            <ExternalLink aria-hidden className={'size-3.5'} />

            {labels.source}
          </a>
        ) : null}

        <span data-test={'chat-reviewed'}>
          {labels.reviewed}: {answer.reviewed}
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
      <span className={'ml-auto min-h-11 content-center'} role={'status'}>
        {labels.reported}
      </span>
    );
  }

  const failed = hasErrored || result.data?.saved === false;

  return (
    <button
      className={
        'hover:text-foreground ml-auto inline-flex min-h-11 items-center gap-1 disabled:opacity-50'
      }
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
      <Flag aria-hidden className={'size-3.5'} />

      {failed ? labels.reportFailed : labels.wrong}
    </button>
  );
}
