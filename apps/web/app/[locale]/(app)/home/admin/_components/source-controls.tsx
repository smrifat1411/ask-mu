'use client';

import { Fragment, useEffect, useId, useRef, useState } from 'react';

import { useRouter } from 'next/navigation';

import { Archive, RefreshCw, RotateCcw, Send, Settings } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useAction } from 'next-safe-action/hooks';

import { toast } from '@kit/ui/sonner';
import { cn } from '@kit/ui/utils';

import { Sheet } from '../../../_components/sheet';
import {
  BUTTON_DANGER,
  BUTTON_GHOST,
  BUTTON_PRIMARY,
  BUTTON_SECONDARY,
  CARD,
  EYEBROW,
  Field,
  HINT,
  ICON,
  INPUT,
  ROW_SUB,
  ROW_TITLE,
  SMALL,
  invalid,
} from '../../../_components/ui';
import {
  ALERT_AFTER,
  BACKUP_LATE,
  DEPARTMENTS,
  MONITOR_EVERY,
  NOTICE_KINDS,
  SOURCE_DELAY,
  SOURCE_EVERY,
  SELECTOR_PARTS,
  SOURCE_PAGES,
  TRUSTS,
} from '../_lib/admin.schema';
import {
  archiveSourceAction,
  requestFetchAction,
  requestTestAlertAction,
  restoreSourceAction,
  setMonitorAction,
  updateSourceAction,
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

/** What the Settings sheet edits (Batch 24) */
export type SourceSetup = {
  id: string;
  name: string;
  role: 'listing' | 'telegram' | 'pages';
  trust: (typeof TRUSTS)[number] | null;
  department: (typeof DEPARTMENTS)[number] | null;
  kinds: (typeof NOTICE_KINDS)[number][];
  every: number | null;
  delay: number;
  pages: number;
  active: boolean;
  items: number;
  address: string | null;
  // Batch 24b: the university layout ('mu'), another site's selectors, or a feed
  reader: 'mu' | 'selectors' | 'feed' | null;
  selectors: Partial<Record<(typeof SELECTOR_PARTS)[number], string>> | null;
};

/** A row of round choices, as on the prototype; native radios, so keys and screen readers work */
export function Choice<T extends string | number>({
  name,
  label,
  options,
  value,
  onChange,
  disabled = [],
}: {
  name: string;
  label: string;
  options: readonly (readonly [T, string])[];
  value: T | null;
  onChange: (value: T) => void;
  disabled?: readonly T[];
}) {
  return (
    <div
      aria-label={label}
      className={'bg-surface-sunken flex rounded-full p-[3px]'}
      role={'radiogroup'}
    >
      {options.map(([option, text]) => (
        <label
          className={
            'text-ink-muted has-[:checked]:bg-surface-raised has-[:checked]:text-ink has-[:checked]:shadow-elev-1 has-[:focus-visible]:outline-ring flex min-h-9 flex-1 cursor-pointer items-center justify-center rounded-full text-[13px] font-semibold has-[:disabled]:cursor-not-allowed has-[:disabled]:opacity-45 has-[:focus-visible]:outline-2'
          }
          key={option}
        >
          <input
            checked={value === option}
            className={'sr-only'}
            disabled={disabled.includes(option)}
            name={name}
            onChange={() => onChange(option)}
            type={'radio'}
            value={option}
          />
          {text}
        </label>
      ))}
    </div>
  );
}

export function SourceActions({
  setup,
  state,
  wait,
}: {
  setup: SourceSetup;
  state: Pending;
  wait: number;
}) {
  const { id, name, active, role } = setup;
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
        {role === 'telegram' ? null : (
          <button
            className={cn(BUTTON_PRIMARY, SMALL, 'disabled:opacity-60')}
            data-test={'fetch-now'}
            disabled={
              !active || Boolean(state) || left > 0 || fetchNow.isPending
            }
            onClick={() => fetchNow.execute({ id })}
            type={'button'}
          >
            <RefreshCw {...ICON} className={'size-5'} />
            {label}
          </button>
        )}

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
        <SourceSettings onClose={() => setOpen(false)} setup={setup} />
      ) : null}
    </>
  );
}

function SourceSettings({
  setup,
  onClose,
}: {
  setup: SourceSetup;
  onClose: () => void;
}) {
  const t = useTranslations('askMu');
  const switchId = useId();
  const nameId = useId();
  const deptId = useId();
  const [draft, setDraft] = useState(setup);
  const [nameError, setNameError] = useState<string | null>(null);
  const [archiving, setArchiving] = useState(false);
  const pageCheck = setup.role === 'pages';
  const listing = setup.role === 'listing';
  // The notice kinds and the pages per run belong to the university layout's reader
  const mu = listing && setup.reader === 'mu';
  // Only the university's own site may be Official; the database refuses the rest
  const officialOk =
    !listing || /^https:\/\/metrouni\.edu\.bd\//.test(setup.address ?? '');

  const onError = ({ error }: { error: { serverError?: string } }) => {
    const code = error.serverError ?? 'ask_mu_unknown';

    if (code === 'ask_mu_source_name_taken') {
      setNameError(t(`errors.${code}`));
    } else {
      toast.error(t(`errors.${code}`));
    }
  };

  const save = useAction(updateSourceAction, {
    onError,
    onSuccess: () => {
      toast.success(t('admin.savedSource'));
      onClose();
    },
  });

  const archive = useAction(archiveSourceAction, {
    onError,
    onSuccess: () => {
      toast.success(t('admin.archivedToast'));
      onClose();
    },
  });

  if (archiving) {
    return (
      <Sheet
        closeLabel={t('admin.cancel')}
        data-test={'source-archive-sheet'}
        onClose={onClose}
        open
        title={t('admin.archiveTitle', { name: setup.name })}
      >
        <p className={'m-0 text-[15px] leading-6'}>
          {t('admin.archiveText', { count: setup.items })}
        </p>

        <button
          className={BUTTON_DANGER}
          data-test={'source-archive-confirm'}
          disabled={archive.isPending}
          onClick={() => archive.execute({ id: setup.id })}
          type={'button'}
        >
          {t('admin.archiveConfirm')}
        </button>

        <button className={BUTTON_GHOST} onClick={onClose} type={'button'}>
          {t('admin.cancel')}
        </button>
      </Sheet>
    );
  }

  const submit = () => {
    const name = draft.name.trim();

    if (name.length < 3 || name.length > 60) {
      setNameError(t('errors.sourceName'));

      return;
    }

    save.execute({
      id: setup.id,
      name,
      trust: draft.trust,
      department: draft.department,
      kinds: mu ? draft.kinds : [],
      every: draft.every,
      delay: draft.delay,
      pages: draft.pages,
      active: draft.active,
    });
  };

  return (
    <Sheet
      closeLabel={t('admin.cancel')}
      data-test={'source-settings-sheet'}
      onClose={onClose}
      open
      title={setup.name}
    >
      {pageCheck ? null : (
        <>
          <Field error={nameError} id={nameId} label={t('admin.sourceName')}>
            <input
              className={INPUT}
              data-test={'source-name'}
              id={nameId}
              maxLength={60}
              onChange={(event) => {
                setNameError(null);
                setDraft({ ...draft, name: event.target.value });
              }}
              value={draft.name}
              {...invalid(nameId, nameError)}
            />
          </Field>

          <dl
            className={
              'm-0 grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 text-sm leading-[22px]'
            }
          >
            <dt className={'text-ink-muted'}>
              {t(listing ? 'admin.address' : 'admin.channel')}
            </dt>
            <dd className={'m-0 text-right font-semibold wrap-anywhere'}>
              {setup.address}
            </dd>
            {SELECTOR_PARTS.map((part) =>
              setup.selectors?.[part] ? (
                <Fragment key={part}>
                  <dt className={'text-ink-muted'}>
                    {t(`admin.selectorNames.${part}`)}
                  </dt>
                  <dd className={'m-0 text-right font-mono wrap-anywhere'}>
                    {setup.selectors[part]}
                  </dd>
                </Fragment>
              ) : null,
            )}
          </dl>

          {listing ? (
            <p className={HINT}>
              {t(
                setup.reader === 'selectors'
                  ? 'admin.addressSelectorsFixed'
                  : 'admin.addressFixed',
              )}
            </p>
          ) : null}

          <fieldset className={'m-0 flex flex-col gap-2 border-0 p-0'}>
            <legend className={cn(EYEBROW, 'mb-2')}>
              {t('admin.trustLabel')}
            </legend>
            <Choice
              disabled={officialOk ? [] : ['official']}
              label={t('admin.trustLabel')}
              name={`${setup.id}-trust`}
              onChange={(trust) => setDraft({ ...draft, trust })}
              options={TRUSTS.map((value) => [
                value,
                t(
                  value === 'official'
                    ? 'admin.trustOfficial'
                    : 'admin.trustUnverified',
                ),
              ])}
              value={draft.trust}
            />
            <p className={HINT}>
              {t(
                !listing
                  ? 'admin.trustChannelHint'
                  : officialOk
                    ? 'admin.trustSiteHint'
                    : 'admin.trustOtherHint',
              )}
            </p>
          </fieldset>

          <Field
            hint={t('admin.departmentHint')}
            id={deptId}
            label={t('admin.departmentOptional')}
          >
            <select
              className={INPUT}
              id={deptId}
              onChange={(event) =>
                setDraft({
                  ...draft,
                  department:
                    (event.target.value as SourceSetup['department']) || null,
                })
              }
              value={draft.department ?? ''}
            >
              <option value={''}>{t('admin.anyDepartment')}</option>
              {DEPARTMENTS.map((value) => (
                <option key={value} value={value}>
                  {t(`departments.${value}`)}
                </option>
              ))}
            </select>
          </Field>

          {mu ? (
            <fieldset className={'m-0 flex flex-col gap-2 border-0 p-0'}>
              <legend className={cn(EYEBROW, 'mb-2')}>
                {t('admin.kindsLabel')}
              </legend>
              {NOTICE_KINDS.map((kind) => {
                const on = draft.kinds.includes(kind);

                return (
                  <label
                    className={'flex items-center gap-3 text-sm'}
                    key={kind}
                  >
                    <input
                      checked={on}
                      className={'accent-brand size-[22px]'}
                      // At least one kind: the last one cannot be unticked
                      disabled={on && draft.kinds.length === 1}
                      onChange={() =>
                        setDraft({
                          ...draft,
                          kinds: on
                            ? draft.kinds.filter((k) => k !== kind)
                            : [...draft.kinds, kind],
                        })
                      }
                      type={'checkbox'}
                    />
                    {t(`admin.kindNames.${kind}`)}
                  </label>
                );
              })}
            </fieldset>
          ) : null}
        </>
      )}

      {setup.role === 'telegram' ? null : (
        <fieldset className={'m-0 flex flex-col gap-2 border-0 p-0'}>
          <legend className={cn(EYEBROW, 'mb-2')}>{t('admin.howOften')}</legend>

          {listing ? (
            <>
              <Choice
                label={t('admin.howOften')}
                name={`${setup.id}-every`}
                onChange={(every) => setDraft({ ...draft, every })}
                options={SOURCE_EVERY.map((value) => [
                  value,
                  t('admin.minutes', { n: value }),
                ])}
                value={draft.every}
              />
              <p className={HINT}>{t('admin.howOftenHint')}</p>
            </>
          ) : (
            <p className={HINT}>{t('admin.dailyHint')}</p>
          )}
        </fieldset>
      )}

      {listing ? (
        <fieldset className={'m-0 flex flex-col gap-2 border-0 p-0'}>
          <legend className={cn(EYEBROW, 'mb-2')}>
            {t('admin.politeness')}
          </legend>
          <span className={ROW_SUB}>{t('admin.waitBetween')}</span>
          <Choice
            label={t('admin.waitBetween')}
            name={`${setup.id}-delay`}
            onChange={(delay) => setDraft({ ...draft, delay })}
            options={SOURCE_DELAY.map((value) => [
              value,
              t('admin.seconds', { n: value }),
            ])}
            value={draft.delay}
          />
          <p className={HINT}>{t('admin.waitHint')}</p>
          {mu ? (
            <>
              <span className={ROW_SUB}>{t('admin.pagesPerRun')}</span>
              <Choice
                label={t('admin.pagesPerRun')}
                name={`${setup.id}-pages`}
                onChange={(pages) => setDraft({ ...draft, pages })}
                options={SOURCE_PAGES.map((value) => [value, String(value)])}
                value={draft.pages}
              />
              <p className={HINT}>{t('admin.pagesHint')}</p>
            </>
          ) : null}
        </fieldset>
      ) : null}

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
        onClick={submit}
        type={'button'}
      >
        {t('admin.save')}
      </button>

      <button className={BUTTON_GHOST} onClick={onClose} type={'button'}>
        {t('admin.cancel')}
      </button>

      {pageCheck ? null : (
        <button
          className={cn(BUTTON_GHOST, 'text-stamp-ink')}
          data-test={'source-archive'}
          onClick={() => setArchiving(true)}
          type={'button'}
        >
          <Archive {...ICON} className={'size-5'} />
          {t('admin.archive')}
        </button>
      )}
    </Sheet>
  );
}

export function RestoreButton({ id }: { id: string }) {
  const t = useTranslations('askMu');

  const restore = useAction(restoreSourceAction, {
    onError: ({ error }) =>
      toast.error(t(`errors.${error.serverError ?? 'ask_mu_unknown'}`)),
    onSuccess: () => toast.success(t('admin.restoredToast')),
  });

  return (
    <button
      className={cn(BUTTON_SECONDARY, SMALL)}
      data-test={'source-restore'}
      disabled={restore.isPending}
      onClick={() => restore.execute({ id })}
      type={'button'}
    >
      <RotateCcw {...ICON} className={'size-5'} />
      {t('admin.restore')}
    </button>
  );
}

type Rules = { every: number; after: number; backup: number };

export function MonitorRules({ rules }: { rules: Rules }) {
  const t = useTranslations('askMu');
  const [draft, setDraft] = useState<Rules | null>(null);

  const groups: [
    keyof Rules,
    'admin.monitorEvery' | 'admin.alertAfter' | 'admin.backupLate',
    'admin.monitorEveryHint' | 'admin.alertAfterHint' | 'admin.backupLateHint',
    [number, string][],
  ][] = [
    [
      'every',
      'admin.monitorEvery',
      'admin.monitorEveryHint',
      MONITOR_EVERY.map((n) => [n, t('admin.minutes', { n })]),
    ],
    [
      'after',
      'admin.alertAfter',
      'admin.alertAfterHint',
      ALERT_AFTER.map((n) => [n, String(n)]),
    ],
    [
      'backup',
      'admin.backupLate',
      'admin.backupLateHint',
      BACKUP_LATE.map((n) => [n, t('admin.hours', { n })]),
    ],
  ];

  const save = useAction(setMonitorAction, {
    onError: ({ error }) =>
      toast.error(t(`errors.${error.serverError ?? 'ask_mu_unknown'}`)),
    onSuccess: () => {
      toast.success(t('admin.savedRules'));
      setDraft(null);
    },
  });

  return (
    <>
      <button
        className={cn(BUTTON_SECONDARY, SMALL)}
        data-test={'monitor-rules'}
        onClick={() => setDraft(rules)}
        type={'button'}
      >
        <Settings {...ICON} className={'size-5'} />
        {t('admin.sourceSettings')}
      </button>

      {draft ? (
        <Sheet
          closeLabel={t('admin.cancel')}
          data-test={'monitor-rules-sheet'}
          onClose={() => setDraft(null)}
          open
          title={t('admin.monitorRules')}
        >
          {groups.map(([key, label, hint, options]) => (
            <fieldset
              className={'m-0 flex flex-col gap-2 border-0 p-0'}
              key={key}
            >
              <legend className={cn(EYEBROW, 'mb-2')}>{t(label)}</legend>
              <Choice
                label={t(label)}
                name={`monitor-${key}`}
                onChange={(value) => setDraft({ ...draft, [key]: value })}
                options={options}
                value={draft[key]}
              />
              <p className={HINT}>{t(hint)}</p>
            </fieldset>
          ))}

          <button
            className={BUTTON_PRIMARY}
            data-test={'monitor-save'}
            disabled={save.isPending}
            onClick={() => save.execute(draft)}
            type={'button'}
          >
            {t('admin.save')}
          </button>

          <button
            className={BUTTON_GHOST}
            onClick={() => setDraft(null)}
            type={'button'}
          >
            {t('admin.cancel')}
          </button>
        </Sheet>
      ) : null}
    </>
  );
}

export function TestAlertButton({
  ready,
  state,
  wait,
  failed,
  children,
}: React.PropsWithChildren<{
  ready: boolean;
  state: 'asked' | null;
  wait: number;
  failed: boolean;
}>) {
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

      <div className={'flex flex-wrap gap-2'}>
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
        {children}
      </div>
    </>
  );
}
