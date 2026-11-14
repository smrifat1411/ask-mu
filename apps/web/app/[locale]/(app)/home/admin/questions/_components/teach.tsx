'use client';

import { useState } from 'react';

import { Check, GraduationCap, Plus } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useAction } from 'next-safe-action/hooks';

import { Link } from '@kit/i18n/navigation';
import { toast } from '@kit/ui/sonner';
import { cn } from '@kit/ui/utils';

import pathsConfig from '~/config/paths.config';

import { Sheet } from '../../../../_components/sheet';
import {
  BUTTON_GHOST,
  BUTTON_PRIMARY,
  BUTTON_SECONDARY,
  HINT,
  ICON,
  LINK,
  LIST,
  ROW,
  ROW_SUB,
  ROW_TITLE,
  SMALL,
  SearchField,
} from '../../../../_components/ui';
import { TEACH_SOURCES } from '../../_lib/admin.schema';
import {
  dismissQuestionAction,
  setReportStatusAction,
  teachAction,
  teachOptionsAction,
  untaughtAction,
} from '../../_lib/server/server-actions';

type From = { source: (typeof TEACH_SOURCES)[number]; id: string };

type Row = { key: string; title_en: string | null; title_bn: string | null };

function useFailure() {
  const t = useTranslations('askMu');

  return ({ error }: { error: { serverError?: string } }) => {
    toast.error(t(`errors.${error.serverError ?? 'ask_mu_unknown'}`));
  };
}

/**
 * Teach: a To do item's button, or a whole Log row. It opens the sheet and loads the
 * question's suggestions and the approved rows then, so the page carries none of them.
 */
export function TeachButton({
  from,
  question,
  children,
}: React.PropsWithChildren<{ from: From; question: string }>) {
  const t = useTranslations('askMu.questions');
  const tr = useTranslations('askMu.review');
  const [open, setOpen] = useState(false);
  const options = useAction(teachOptionsAction, { onError: useFailure() });

  const show = () => {
    setOpen(true);
    options.execute(from);
  };

  return (
    <>
      {children ? (
        <button
          className={cn(
            ROW,
            'active:bg-brand-soft w-full text-left transition-transform duration-[120ms] active:scale-[.99]',
          )}
          data-test={'questions-log-row'}
          onClick={show}
          type={'button'}
        >
          {children}
        </button>
      ) : (
        <button
          className={cn(BUTTON_SECONDARY, SMALL)}
          data-test={'questions-teach'}
          onClick={show}
          type={'button'}
        >
          <GraduationCap {...ICON} className={'size-4'} />
          {t('teach')}
        </button>
      )}

      <Sheet
        closeLabel={tr('cancel')}
        data-test={'teach-sheet'}
        onClose={() => setOpen(false)}
        open={open}
        title={t('teachTitle')}
      >
        <TeachForm
          from={from}
          onDone={() => setOpen(false)}
          options={options.result.data}
          question={question}
        />
      </Sheet>
    </>
  );
}

// The question and the ways out show at once; the rows follow when they load
function TeachForm({
  from,
  question,
  options: { suggested, rows } = { suggested: [], rows: [] },
  onDone,
}: {
  from: From;
  question: string;
  options?: { suggested: string[]; rows: Row[] };
  onDone: () => void;
}) {
  const t = useTranslations('askMu.questions');
  const locale = useLocale();
  const failed = useFailure();
  const [query, setQuery] = useState('');
  const [picked, setPicked] = useState<string | null>(null);
  const pick = picked ?? suggested[0] ?? null;

  const title = (row: Row) =>
    (locale === 'bn'
      ? (row.title_bn ?? row.title_en)
      : (row.title_en ?? row.title_bn)) ?? row.key;

  const byKey = new Map(rows.map((row) => [row.key, row]));
  const words = query.trim().toLowerCase();
  const shown = [
    ...suggested.flatMap((key) => byKey.get(key) ?? []),
    ...rows.filter((row) => !suggested.includes(row.key)),
  ].filter(
    (row) =>
      !words ||
      [row.title_en, row.title_bn].some((text) =>
        text?.toLowerCase().includes(words),
      ),
  );

  const teach = useAction(teachAction, {
    onSuccess: () => {
      const row = pick ? byKey.get(pick) : undefined;

      toast.success(t('taughtToast', { row: row ? title(row) : '' }));
      onDone();
    },
    onError: failed,
  });

  const dismiss = useAction(dismissQuestionAction, {
    onSuccess: () => {
      toast.success(t('dismissedToast'));
      onDone();
    },
    onError: failed,
  });

  return (
    <div className={'flex flex-col gap-3'}>
      <p
        className={'text-base leading-6 font-semibold wrap-anywhere'}
        data-test={'teach-question'}
      >
        “{question}”
      </p>

      <p className={HINT}>{t('teachHint')}</p>

      <SearchField
        label={t('searchAnswers')}
        onChange={(event) => setQuery(event.target.value)}
        value={query}
      />

      <div
        aria-label={t('teachTitle')}
        className={cn(LIST, 'max-h-[38dvh] overflow-y-auto')}
        role={'radiogroup'}
      >
        {rows.length === 0 ? (
          <p className={cn(HINT, 'px-4 py-3')} role={'status'}>
            {t('loading')}
          </p>
        ) : shown.length === 0 ? (
          <p className={cn(HINT, 'px-4 py-3')}>{t('logNone')}</p>
        ) : (
          shown.map((row) => (
            <button
              aria-checked={pick === row.key}
              className={cn(
                ROW,
                'w-full text-left',
                pick === row.key && 'bg-brand-soft',
              )}
              data-test={'teach-row'}
              key={row.key}
              onClick={() => setPicked(row.key)}
              role={'radio'}
              type={'button'}
            >
              <span className={'min-w-0 flex-1'}>
                <span className={cn(ROW_TITLE, 'block wrap-anywhere')}>
                  {title(row)}
                </span>

                {suggested.includes(row.key) ? (
                  <span className={cn(ROW_SUB, 'block')}>{t('suggested')}</span>
                ) : null}
              </span>

              {pick === row.key ? (
                <Check {...ICON} className={'text-brand size-5 shrink-0'} />
              ) : null}
            </button>
          ))
        )}
      </div>

      <button
        className={BUTTON_PRIMARY}
        data-test={'teach-submit'}
        disabled={!pick || teach.isPending}
        onClick={() => pick && teach.execute({ ...from, contentKey: pick })}
        type={'button'}
      >
        {t('teach')}
      </button>

      <Link
        className={BUTTON_GHOST}
        href={`${pathsConfig.app.adminKnowledge}?mode=text`}
      >
        <Plus {...ICON} className={'size-5'} />
        {t('noneFits')}
      </Link>

      {from.source === 'log' ? null : (
        <button
          className={BUTTON_GHOST}
          data-test={'teach-dismiss'}
          disabled={dismiss.isPending}
          onClick={() => dismiss.execute(from)}
          type={'button'}
        >
          {t('notUni')}
        </button>
      )}
    </div>
  );
}

/** "The information is wrong": the admin fixes the row on Review, then marks it done. */
export function DoneButton({ id }: { id: string }) {
  const t = useTranslations('askMu.questions');
  const { execute, isPending } = useAction(setReportStatusAction, {
    onSuccess: () => toast.success(t('doneToast')),
    onError: useFailure(),
  });

  return (
    <button
      className={cn(BUTTON_GHOST, SMALL)}
      data-test={'questions-done'}
      disabled={isPending}
      onClick={() => execute({ id, status: 'fixed' })}
      type={'button'}
    >
      {t('done')}
    </button>
  );
}

export function RemoveTaught({ id }: { id: string }) {
  const t = useTranslations('askMu.questions');
  const { execute, isPending } = useAction(untaughtAction, {
    onSuccess: () => toast.success(t('removedToast')),
    onError: useFailure(),
  });

  return (
    <button
      className={cn(LINK, 'text-stamp-ink shrink-0 disabled:opacity-50')}
      data-test={'taught-remove'}
      disabled={isPending}
      onClick={() => execute({ id })}
      type={'button'}
    >
      {t('remove')}
    </button>
  );
}
