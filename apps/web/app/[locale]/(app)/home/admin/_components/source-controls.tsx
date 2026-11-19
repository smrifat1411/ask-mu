'use client';

import { useEffect, useId, useRef, useState } from 'react';

import { useRouter } from 'next/navigation';

import { RefreshCw, Send, Settings } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useAction } from 'next-safe-action/hooks';

import { toast } from '@kit/ui/sonner';
import { cn } from '@kit/ui/utils';

import { Sheet } from '../../../_components/sheet';
import {
  BUTTON_GHOST,
  BUTTON_PRIMARY,
  BUTTON_SECONDARY,
  CARD,
  EYEBROW,
  HINT,
  ICON,
  ROW_SUB,
  ROW_TITLE,
  SMALL,
} from '../../../_components/ui';
import { SOURCE_EVERY } from '../_lib/admin.schema';
import {
  requestFetchAction,
  requestTestAlertAction,
  setSourceAction,
} from '../_lib/server/server-actions';
import { SWITCH } from './auto-approve-switch';

type Pending = 'asked' | 'running' | null;

/** Seconds left of the one-a-minute rule, counted down from the database's figure */
function useWait(seconds: number) {
  const [left, setLeft] = useState(seconds);

  useEffect(() => {
    setLeft(seconds);

    if (seconds <= 0) {
      return;
    }

    const started = Date.now();
    const timer = setInterval(() => {
      const next = seconds - Math.floor((Date.now() - started) / 1000);

      setLeft(Math.max(0, next));

      if (next <= 0) {
        clearInterval(timer);
      }
    }, 1000);

    return () => clearInterval(timer);
  }, [seconds]);

  return left;
}

/** Says once when a request the page was waiting on has finished */
function useDone(state: Pending, onDone: () => void) {
  const before = useRef(state);

  useEffect(() => {
    if (before.current && !state) {
      onDone();
    }

    before.current = state;
  });
}

/** While a request waits or runs, reload the page's data every 5 s to show its progress */
export function RefreshWhilePending({ pending }: { pending: boolean }) {
  const router = useRouter();

  useEffect(() => {
    if (!pending) {
      return;
    }

    const timer = setInterval(() => router.refresh(), 5000);

    return () => clearInterval(timer);
  }, [pending, router]);

  return null;
}

export function SourceActions({
  id,
  name,
  every,
  active,
  state,
  wait,
}: {
  id: string;
  name: string;
  every: number;
  active: boolean;
  state: Pending;
  wait: number;
}) {
  const t = useTranslations('askMu');
  const left = useWait(wait);
  const [open, setOpen] = useState(false);

  useDone(state, () => toast.success(t('admin.fetchDone', { name })));

  const fetchNow = useAction(requestFetchAction, {
    onError: ({ error }) =>
      toast.error(t(`errors.${error.serverError ?? 'ask_mu_unknown'}`)),
  });

  const label =
    state === 'asked'
      ? t('admin.fetchAsked')
      : state === 'running'
        ? t('admin.fetchRunning')
        : left > 0
          ? t('admin.againIn', { n: left })
          : t('admin.fetchNow');

  const line = !active
    ? null
    : state === 'asked'
      ? t('admin.askedLine')
      : state === 'running'
        ? t('admin.runningLine')
        : left > 0
          ? t('admin.coolHint')
          : null;

  return (
    <>
      {line ? (
        <p
          className={cn(HINT, state && 'text-ink')}
          data-test={'source-line'}
          role={'status'}
        >
          {line}
        </p>
      ) : null}

      <div className={'flex flex-wrap gap-2'}>
        <button
          className={cn(BUTTON_PRIMARY, SMALL, 'disabled:opacity-60')}
          data-test={'fetch-now'}
          disabled={!active || Boolean(state) || left > 0 || fetchNow.isPending}
          onClick={() => fetchNow.execute({ id })}
          type={'button'}
        >
          <RefreshCw {...ICON} className={'size-5'} />
          {label}
        </button>

        <button
          className={cn(BUTTON_SECONDARY, SMALL)}
          data-test={'source-settings'}
          onClick={() => setOpen(true)}
          type={'button'}
        >
          <Settings {...ICON} className={'size-5'} />
          {t('admin.sourceSettings')}
        </button>
      </div>

      {/* Mounted only while open, so it starts from the saved values every time */}
      {open ? (
        <SourceSettings
          active={active}
          every={every}
          id={id}
          name={name}
          onClose={() => setOpen(false)}
        />
      ) : null}
    </>
  );
}

function SourceSettings({
  id,
  name,
  every,
  active,
  onClose,
}: {
  id: string;
  name: string;
  every: number;
  active: boolean;
  onClose: () => void;
}) {
  const t = useTranslations('askMu');
  const switchId = useId();
  const [draft, setDraft] = useState({ every, active });

  const save = useAction(setSourceAction, {
    onError: ({ error }) =>
      toast.error(t(`errors.${error.serverError ?? 'ask_mu_unknown'}`)),
    onSuccess: () => {
      toast.success(t('admin.savedSource'));
      onClose();
    },
  });

  return (
    <Sheet
      closeLabel={t('admin.cancel')}
      data-test={'source-settings-sheet'}
      onClose={onClose}
      open
      title={name}
    >
      <fieldset className={'m-0 flex flex-col gap-2 border-0 p-0'}>
        <legend className={cn(EYEBROW, 'mb-2')}>{t('admin.howOften')}</legend>

        {every < 1440 ? (
          <>
            <div className={'bg-surface-sunken flex rounded-full p-[3px]'}>
              {SOURCE_EVERY.map((value) => (
                <label
                  className={
                    'text-ink-muted has-[:checked]:bg-surface-raised has-[:checked]:text-ink has-[:checked]:shadow-elev-1 has-[:focus-visible]:outline-ring flex min-h-9 flex-1 cursor-pointer items-center justify-center rounded-full text-[13px] font-semibold has-[:focus-visible]:outline-2'
                  }
                  key={value}
                >
                  <input
                    checked={draft.every === value}
                    className={'sr-only'}
                    name={`${id}-every`}
                    onChange={() => setDraft({ ...draft, every: value })}
                    type={'radio'}
                    value={value}
                  />
                  {t('admin.minutes', { n: value })}
                </label>
              ))}
            </div>

            <p className={HINT}>{t('admin.howOftenHint')}</p>
          </>
        ) : (
          <p className={HINT}>{t('admin.dailyHint')}</p>
        )}
      </fieldset>

      <label
        className={cn(CARD, 'flex cursor-pointer items-center gap-3 p-4')}
        htmlFor={switchId}
      >
        <span className={'flex min-w-0 flex-1 flex-col gap-0.5'}>
          <span className={ROW_TITLE}>{t('admin.runAuto')}</span>
          <span className={ROW_SUB}>
            {t(draft.active ? 'admin.runAutoOn' : 'admin.runAutoOff')}
          </span>
        </span>

        <input
          checked={draft.active}
          className={SWITCH}
          data-test={'source-active'}
          id={switchId}
          onChange={(event) =>
            setDraft({ ...draft, active: event.target.checked })
          }
          role={'switch'}
          type={'checkbox'}
        />
      </label>

      <button
        className={BUTTON_PRIMARY}
        data-test={'source-save'}
        disabled={save.isPending}
        onClick={() => save.execute({ id, ...draft })}
        type={'button'}
      >
        {t('admin.save')}
      </button>

      <button className={BUTTON_GHOST} onClick={onClose} type={'button'}>
        {t('admin.cancel')}
      </button>
    </Sheet>
  );
}

export function TestAlertButton({
  ready,
  state,
  wait,
  failed,
}: {
  ready: boolean;
  state: 'asked' | null;
  wait: number;
  failed: boolean;
}) {
  const t = useTranslations('askMu');
  const left = useWait(wait);

  useDone(state, () =>
    failed
      ? toast.error(t('admin.testNotSent'))
      : toast.success(t('admin.testSent')),
  );

  const send = useAction(requestTestAlertAction, {
    onError: ({ error }) =>
      toast.error(t(`errors.${error.serverError ?? 'ask_mu_unknown'}`)),
  });

  return (
    <>
      {state ? (
        <p className={cn(HINT, 'text-ink')} role={'status'}>
          {t('admin.testAskedLine')}
        </p>
      ) : null}

      <div>
        <button
          className={cn(BUTTON_SECONDARY, SMALL, 'disabled:opacity-60')}
          data-test={'test-alert'}
          disabled={!ready || Boolean(state) || left > 0 || send.isPending}
          onClick={() => send.execute()}
          type={'button'}
        >
          <Send {...ICON} className={'size-5'} />
          {state
            ? t('admin.fetchAsked')
            : left > 0
              ? t('admin.againIn', { n: left })
              : t('admin.testAlert')}
        </button>
      </div>
    </>
  );
}
