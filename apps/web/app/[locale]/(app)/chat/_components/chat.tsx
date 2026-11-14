'use client';

import { useEffect, useRef, useState, useSyncExternalStore } from 'react';

import {
  ExternalLink,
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

import { DoelLottie, preloadDoel } from '~/components/doel';
import pathsConfig from '~/config/paths.config';

import { AppBar } from '../../_components/app-bar';
import { LanguageSwitch } from '../../_components/language-switch';
import { MAX_MESSAGE, messageLength } from '../_lib/chat.schema';
import { linesOf, shownPositions } from '../_lib/lines';
import {
  ChatAnswer,
  ChatReply,
  LANGUAGE_TAGS,
  REPLIES,
  emptyReply,
  leadOf,
  styleWithoutModel,
} from '../_lib/replies';
import { sendMessageAction } from '../_lib/server/server-actions';
import { PendingReply, Reply } from './reply';

// The limit stays out of the way until it matters
const SHOW_COUNT_FROM = 400;

// Doel thinks at least this long, so a fast reply does not flash the animation and vanish
const MIN_THINK_MS = 700;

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
    leadOf(reply),
    reply.contact,
    ...reply.notices.map(({ title }) => title),
    // What shows first, as the card shows it; the rest is one tap away under Full answer
    ...reply.answers.flatMap((answer) => {
      const lines = linesOf(answer.text);
      const shown = shownPositions(lines, answer.lines);

      return [
        answer.needsReview ? labels.changed : null,
        shown.length > 0
          ? shown.map((position) => lines[position]!.text).join(' ')
          : answer.text,
      ];
    }),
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

// In the widget the app's own pages open in a new tab: only the chat may sit inside
// another site, and the person stays on the page they came from
function openOutside(event: React.MouseEvent) {
  const link = (event.target as Element).closest('a');

  if (link && link.target !== '_blank') {
    event.preventDefault();
    window.open(link.href, '_blank', 'noopener');
  }
}

/**
 * History lives in this component only, so it goes when the page does. Answered messages
 * are stored nowhere. `embedded` is the widget's copy (/embed): no tab bar below it, and
 * no account, because a browser keeps the sign-in cookie out of another site's iframe.
 */
export function Chat({ embedded = false }: { embedded?: boolean }) {
  const t = useTranslations('askMu.chat');
  const nav = useTranslations('askMu.nav');
  const online = useOnline();

  const [entries, setEntries] = useState<Entry[]>([]);
  const [draft, setDraft] = useState('');
  const [waiting, setWaiting] = useState(false);

  const input = useRef<HTMLTextAreaElement>(null);
  const latest = useRef<HTMLLIElement>(null);
  const sentAt = useRef(0);

  // The renderer and the thinking animation load while the person reads the welcome
  useEffect(() => preloadDoel(['think', 'idle', 'empty']), []);

  // Text typed before the page finished loading sits in the box but not in state, and Send
  // would stay off until the next key. The widget loads on the click, so people type early.
  useEffect(() => setDraft(input.current?.value ?? ''), []);

  function afterThinking(update: () => void) {
    const left = MIN_THINK_MS - (performance.now() - sentAt.current);

    setTimeout(
      () => {
        update();
        setWaiting(false);
      },
      Math.max(0, left),
    );
  }

  const lastAnswered = entries.findLast(
    (entry): entry is Extract<Entry, { from: 'assistant' }> =>
      entry.from === 'assistant',
  );
  const lastReply = lastAnswered?.reply;
  // A follow-on ("urgent hole?") is read against the answer just before (Batch 19d),
  // named by the question that first found it
  const lastAnswer = lastReply?.answers[0];
  const previous =
    lastAnswer && lastAnswered
      ? {
          key: lastAnswer.key,
          question: lastReply.followsOn ?? lastAnswered.question,
        }
      : undefined;
  const lastEntry = entries.at(-1);
  const failedLast = lastEntry?.from === 'person' && lastEntry.failed;

  const { execute } = useAction(sendMessageAction, {
    onSuccess: ({ data, input: { text } }) =>
      afterThinking(() => {
        if (data) {
          setEntries((list) => [
            ...list,
            { from: 'assistant', question: text, reply: data },
          ]);
        }

        if (data?.refused) {
          setDraft(text);
        }
      }),
    // The message stays where it was sent, marked, with a way to send it again
    onError: () =>
      afterThinking(() =>
        setEntries((list) =>
          list.map((entry, index) =>
            index === list.length - 1 && entry.from === 'person'
              ? { ...entry, failed: true }
              : entry,
          ),
        ),
      ),
  });

  function send(text: string) {
    const message = text.trim();

    if (!message || waiting) {
      return;
    }

    sentAt.current = performance.now();
    setWaiting(true);
    setEntries((list) => [...list, { from: 'person', text: message }]);
    setDraft('');
    execute({
      text: message,
      language: lastReply?.language,
      channel: embedded ? 'widget' : 'app',
      previous,
    });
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

  // The start of the newest entry, because a long answer must be read from its top. The
  // list scrolls smoothly unless the person asked for less motion (motion-safe).
  useEffect(() => {
    latest.current?.scrollIntoView({ block: 'start' });
  }, [entries.length, waiting]);

  const count = messageLength(draft);
  const failedStyle =
    failedLast && styleWithoutModel(lastEntry.text, lastReply?.language);

  return (
    <div
      className={cn(
        'flex flex-col',
        embedded
          ? 'h-dvh'
          : 'h-[calc(100dvh-4.25rem-env(safe-area-inset-bottom))] md:h-dvh',
      )}
      onClickCapture={embedded ? openOutside : undefined}
    >
      <AppBar band title={'Ask MU'}>
        <LanguageSwitch />

        <Link
          aria-label={embedded ? t('openFull') : nav('account')}
          className={
            'active:bg-brand-soft/20 grid size-11 shrink-0 place-items-center rounded-full'
          }
          data-test={embedded ? 'chat-open-full' : undefined}
          href={embedded ? pathsConfig.app.chat : pathsConfig.app.home}
          target={embedded ? '_blank' : undefined}
        >
          {embedded ? (
            <ExternalLink aria-hidden className={'size-5'} strokeWidth={1.75} />
          ) : (
            <User aria-hidden className={'size-5'} strokeWidth={1.75} />
          )}
        </Link>
      </AppBar>

      {online ? null : (
        <p
          className={
            'bg-ink text-surface animate-drop flex items-center gap-2 px-4 py-2 text-[13px] leading-[18px] font-semibold'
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
        className={
          'flex-1 overflow-y-auto overscroll-contain motion-safe:scroll-smooth'
        }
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
                    index === entries.length - 1 && !waiting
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

              {waiting ? (
                <li className={'scroll-mt-4'} ref={latest}>
                  <PendingReply label={t('pending')} slowLabel={t('slow')} />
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
            : lastReply && !waiting
              ? LANGUAGE_TAGS[lastReply.language]
              : undefined
        }
      >
        {waiting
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
        {lastEntry?.from === 'assistant' && !waiting ? (
          <NextQuestions
            key={entries.length}
            label={t('next')}
            onPick={send}
            reply={lastEntry.reply}
          />
        ) : null}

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
            className={cn(
              'bg-brand text-on-brand disabled:bg-surface-sunken disabled:text-ink-muted relative grid size-11 shrink-0 place-items-center rounded-full transition-[transform,background-color] duration-[120ms] active:scale-[.94] disabled:cursor-not-allowed',
              // Grows in when there is something to send, spins while the reply comes
              waiting
                ? 'after:border-t-brand after:absolute after:inset-0.5 after:animate-spin after:rounded-full after:border-2 after:border-transparent'
                : 'disabled:scale-90',
            )}
            data-test={'chat-send'}
            disabled={waiting || !draft.trim()}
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
  const [greetings, setGreetings] = useState(0);

  return (
    <>
      <section
        className={
          'bg-brand-band text-on-band flex flex-col items-center gap-2.5 rounded-b-[28px] px-6 pt-1 pb-7 text-center'
        }
      >
        <button
          aria-label={t('doel')}
          className={
            'bg-mascot-plate grid aspect-square w-[120px] place-items-center rounded-full transition-transform duration-[120ms] active:scale-[.94]'
          }
          data-test={'chat-doel'}
          onClick={() => setGreetings((count) => count + 1)}
          type={'button'}
        >
          <DoelLottie
            className={'size-[104px]'}
            key={greetings}
            mood={'greet'}
            then={'idle'}
          />
        </button>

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
          {EXAMPLES.map(({ key, lang }, index) => (
            <li
              className={'animate-rise-slow max-w-full'}
              key={key}
              style={{ animationDelay: `${150 + index * 50}ms` }}
            >
              <button
                className={CHIP}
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

const CHIP =
  'border-line bg-surface-raised active:bg-brand-soft inline-flex min-h-9 max-w-full items-center rounded-full border px-3.5 text-left text-sm leading-5 font-medium transition-[transform,background-color] duration-[120ms] active:scale-[.97]';

/** Two questions to ask next, from the topic just answered, in its language style. */
function NextQuestions({
  reply,
  label,
  onPick,
}: {
  reply: ChatReply;
  label: string;
  onPick: (text: string) => void;
}) {
  if (reply.next.length === 0) {
    return null;
  }

  return (
    <ul
      aria-label={label}
      className={'flex [scrollbar-width:none] gap-2 overflow-x-auto pb-2'}
      data-test={'chat-next'}
      lang={LANGUAGE_TAGS[reply.language]}
    >
      {reply.next.map((question, index) => (
        <li
          className={'animate-rise-slow shrink-0'}
          key={question}
          style={{ animationDelay: `${450 + index * 70}ms` }}
        >
          <button
            className={CHIP}
            data-test={'chat-next-question'}
            onClick={() => onPick(question)}
            type={'button'}
          >
            {question}
          </button>
        </li>
      ))}
    </ul>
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
    <div className={'flex flex-col items-end gap-2'}>
      <p
        className={
          'bg-brand text-on-brand animate-send max-w-[85%] origin-bottom-right rounded-[22px] rounded-br-[6px] px-3.5 py-2.5 leading-[26px] wrap-anywhere whitespace-pre-line'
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
