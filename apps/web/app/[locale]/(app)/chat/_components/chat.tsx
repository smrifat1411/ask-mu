'use client';

import { useEffect, useRef, useState, useSyncExternalStore } from 'react';

import {
  RefreshCw,
  SendHorizontal,
  TriangleAlert,
  User,
  WifiOff,
} from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useAction } from 'next-safe-action/hooks';

import { Link } from '@kit/i18n/navigation';
import { cn } from '@kit/ui/utils';

import { DoelLottie } from '~/components/doel';
import pathsConfig from '~/config/paths.config';

import { AppBar } from '../../_components/app-bar';
import { LanguageSwitch } from '../../_components/language-switch';
import { MAX_MESSAGE, messageLength } from '../_lib/chat.schema';
import {
  ChatAnswer,
  ChatReply,
  LANGUAGE_TAGS,
  REPLIES,
  emptyReply,
  styleWithoutModel,
} from '../_lib/replies';
import { sendMessageAction } from '../_lib/server/server-actions';
import { PendingReply, Reply } from './reply';

// The limit stays out of the way until it matters
const SHOW_COUNT_FROM = 400;

// Real topics in all three language styles, so the first screen shows each one works
const EXAMPLES = [
  { key: 'fees', lang: 'en' },
  { key: 'eligibility', lang: 'bn' },
  { key: 'library', lang: 'bn-Latn' },
  { key: 'notices', lang: 'bn-Latn' },
  { key: 'count', lang: 'bn-Latn' },
  { key: 'transcript', lang: 'bn' },
] as const;

type Entry =
  | { from: 'person'; text: string; failed?: boolean }
  | { from: 'assistant'; question: string; reply: ChatReply };

function spokenText(reply: ChatReply) {
  const labels = REPLIES[reply.language];

  return [
    reply.count,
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

function useOnline() {
  return useSyncExternalStore(
    (onChange) => {
      window.addEventListener('online', onChange);
      window.addEventListener('offline', onChange);

      return () => {
        window.removeEventListener('online', onChange);
        window.removeEventListener('offline', onChange);
      };
    },
    () => navigator.onLine,
    () => true,
  );
}

/**
 * History lives in this component only, so it goes when the page does. Answered messages
 * are stored nowhere.
 */
export function Chat() {
  const t = useTranslations('askMu.chat');
  const nav = useTranslations('askMu.nav');
  const online = useOnline();

  const [entries, setEntries] = useState<Entry[]>([]);
  const [draft, setDraft] = useState('');

  const input = useRef<HTMLTextAreaElement>(null);
  const latest = useRef<HTMLLIElement>(null);

  const lastReply = entries.findLast(
    (entry) => entry.from === 'assistant',
  )?.reply;
  const lastEntry = entries.at(-1);
  const failedLast = lastEntry?.from === 'person' && lastEntry.failed;

  const { execute, isPending } = useAction(sendMessageAction, {
    onSuccess: ({ data, input: { text } }) => {
      if (data) {
        setEntries((list) => [
          ...list,
          { from: 'assistant', question: text, reply: data },
        ]);
      }

      if (data?.refused) {
        setDraft(text);
      }
    },
    // The message stays where it was sent, marked, with a way to send it again
    onError: () => {
      setEntries((list) =>
        list.map((entry, index) =>
          index === list.length - 1 && entry.from === 'person'
            ? { ...entry, failed: true }
            : entry,
        ),
      );
    },
  });

  function send(text: string) {
    const message = text.trim();

    if (!message || isPending) {
      return;
    }

    setEntries((list) => [...list, { from: 'person', text: message }]);
    setDraft('');
    execute({ text: message, language: lastReply?.language });
  }

  function retry(index: number, text: string) {
    setEntries((list) => list.filter((_, at) => at !== index));
    send(text);
  }

  // A related row is already in hand, so it opens as its own reply, with no round trip
  function pick(answer: ChatAnswer, language: ChatReply['language']) {
    setEntries((list) => [
      ...list,
      { from: 'person', text: answer.title },
      {
        from: 'assistant',
        question: answer.title,
        reply: { ...emptyReply(language, null), answers: [answer] },
      },
    ]);
  }

  // The start of the newest entry, because a long answer must be read from its top
  useEffect(() => {
    latest.current?.scrollIntoView({ block: 'start' });
  }, [entries.length, isPending]);

  const count = messageLength(draft);
  const failedStyle =
    failedLast && styleWithoutModel(lastEntry.text, lastReply?.language);

  return (
    <div
      className={
        'flex h-[calc(100dvh-4.25rem-env(safe-area-inset-bottom))] flex-col md:h-dvh'
      }
    >
      <AppBar band title={'Ask MU'}>
        <LanguageSwitch />

        <Link
          aria-label={nav('account')}
          className={
            'active:bg-brand-soft/20 grid size-11 shrink-0 place-items-center rounded-full'
          }
          href={pathsConfig.app.home}
        >
          <User aria-hidden className={'size-5'} strokeWidth={1.75} />
        </Link>
      </AppBar>

      {online ? null : (
        <p
          className={
            'bg-ink text-surface flex items-center gap-2 px-4 py-2 text-[13px] leading-[18px] font-semibold'
          }
          data-test={'chat-offline'}
          role={'status'}
        >
          <WifiOff aria-hidden className={'size-5'} strokeWidth={1.75} />
          {t('offline')}
        </p>
      )}

      <div
        aria-label={t('history')}
        className={'flex-1 overflow-y-auto overscroll-contain'}
        role={'region'}
        tabIndex={0}
      >
        {entries.length === 0 ? (
          <Welcome onPick={send} />
        ) : (
          <>
            <h1 className={'sr-only'}>{t('welcome')}</h1>

            <ol
              className={
                'mx-auto flex w-full max-w-[760px] flex-col gap-3 p-4 md:px-8 md:py-6'
              }
            >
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
                    <PersonMessage
                      entry={entry}
                      onRetry={() => retry(index, entry.text)}
                      retryLabel={t('retry')}
                      style={styleWithoutModel(entry.text, lastReply?.language)}
                    />
                  ) : (
                    <Reply
                      onPick={(answer) => pick(answer, entry.reply.language)}
                      question={entry.question}
                      reply={entry.reply}
                    />
                  )}
                </li>
              ))}

              {isPending ? (
                <li className={'scroll-mt-4'} ref={latest}>
                  <PendingReply label={t('pending')} />
                </li>
              ) : null}
            </ol>
          </>
        )}
      </div>

      <p
        aria-live={'polite'}
        className={'sr-only'}
        data-test={'chat-live'}
        lang={
          failedStyle
            ? LANGUAGE_TAGS[failedStyle]
            : lastReply && !isPending
              ? LANGUAGE_TAGS[lastReply.language]
              : undefined
        }
      >
        {isPending
          ? t('pending')
          : failedStyle
            ? REPLIES[failedStyle].offline
            : lastReply
              ? spokenText(lastReply)
              : null}
      </p>

      <form
        className={
          'bg-surface mx-auto w-full max-w-[760px] px-3 pt-2 pb-2.5 md:px-8 md:pt-3 md:pb-5'
        }
        onSubmit={(event) => {
          event.preventDefault();
          send(draft);
          input.current?.focus();
        }}
      >
        <div
          className={
            'border-line bg-surface-raised shadow-elev-2 focus-within:border-ring flex items-end gap-2 rounded-[22px] border py-1.5 pr-1.5 pl-4 focus-within:shadow-[0_0_0_1px_var(--ring),var(--elev-2)]'
          }
        >
          <label className={'sr-only'} htmlFor={'chat-input'}>
            {t('label')}
          </label>

          <textarea
            aria-describedby={'chat-count'}
            className={
              'placeholder:text-ink-muted field-sizing-content max-h-[120px] min-h-11 min-w-0 flex-1 resize-none bg-transparent py-2.5 text-base leading-6 outline-none'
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

          <button
            aria-label={t('send')}
            className={
              'bg-brand text-on-brand disabled:bg-surface-sunken disabled:text-ink-muted grid size-11 shrink-0 place-items-center rounded-full disabled:cursor-not-allowed'
            }
            data-test={'chat-send'}
            disabled={isPending || !draft.trim()}
            type={'submit'}
          >
            <SendHorizontal
              aria-hidden
              className={'size-5'}
              strokeWidth={1.75}
            />
          </button>
        </div>

        <p
          className={cn(
            'px-4 pt-1 text-right text-xs leading-4 font-medium tabular-nums',
            count > MAX_MESSAGE ? 'text-stamp-ink' : 'text-ink-muted',
            count < SHOW_COUNT_FROM && 'sr-only',
          )}
          data-test={'chat-count'}
          id={'chat-count'}
        >
          {t('count', { count, limit: MAX_MESSAGE })}
        </p>
      </form>
    </div>
  );
}

function Welcome({ onPick }: { onPick: (text: string) => void }) {
  const t = useTranslations('askMu.chat');

  return (
    <>
      <section
        className={
          'bg-brand-band text-on-band flex flex-col items-center gap-2.5 rounded-b-[28px] px-6 pt-1 pb-7 text-center'
        }
      >
        <span
          className={
            'bg-mascot-plate grid aspect-square w-[120px] place-items-center rounded-full'
          }
        >
          <DoelLottie className={'size-[104px]'} mood={'greet'} />
        </span>

        <h1
          className={
            'text-[30px] leading-9 font-bold tracking-[-0.01em] text-balance'
          }
        >
          {t('welcome')}
        </h1>

        <p className={'text-on-band-muted max-w-[34ch] text-sm leading-[22px]'}>
          {t('tagline')}
        </p>
      </section>

      <div
        className={
          'mx-auto flex w-full max-w-[760px] flex-col gap-3.5 p-4 md:px-8 md:py-6'
        }
      >
        <h2
          className={
            'text-ink-muted text-xs leading-4 font-semibold tracking-[0.06em] uppercase'
          }
        >
          {t('examples')}
        </h2>

        <ul className={'flex flex-wrap gap-2'}>
          {EXAMPLES.map(({ key, lang }) => (
            <li className={'max-w-full'} key={key}>
              <button
                className={
                  'border-line bg-surface-raised active:bg-brand-soft inline-flex min-h-9 max-w-full items-center rounded-full border px-3.5 text-left text-sm leading-5 font-medium transition-colors duration-[120ms]'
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
    </>
  );
}

function PersonMessage({
  entry,
  style,
  retryLabel,
  onRetry,
}: {
  entry: Extract<Entry, { from: 'person' }>;
  style: ChatReply['language'];
  retryLabel: string;
  onRetry: () => void;
}) {
  return (
    <div className={'animate-rise flex flex-col items-end gap-2'}>
      <p
        className={
          'bg-brand text-on-brand max-w-[85%] rounded-[22px] rounded-br-[6px] px-3.5 py-2.5 leading-[26px] wrap-anywhere whitespace-pre-line'
        }
        data-test={'chat-person'}
      >
        {entry.text}
      </p>

      {entry.failed ? (
        <p
          className={
            'text-stamp-ink flex flex-wrap items-center justify-end gap-x-2 gap-y-0.5 text-right text-[13px] leading-[18px] font-medium'
          }
          data-test={'chat-failed'}
          lang={LANGUAGE_TAGS[style]}
        >
          <span>
            <TriangleAlert
              aria-hidden
              className={'mr-1 inline size-4 align-[-3px]'}
              strokeWidth={1.75}
            />
            {REPLIES[style].offline}
          </span>

          <button
            className={
              'text-brand inline-flex min-h-9 items-center gap-1 font-semibold'
            }
            onClick={onRetry}
            type={'button'}
          >
            <RefreshCw aria-hidden className={'size-4'} strokeWidth={1.75} />
            {retryLabel}
          </button>
        </p>
      ) : null}
    </div>
  );
}
