'use client';

import { useId, useState } from 'react';

import { Check, ListChecks } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useAction } from 'next-safe-action/hooks';

import { toast } from '@kit/ui/sonner';

import { Sheet } from '../../../_components/sheet';
import {
  BUTTON_GHOST,
  BUTTON_PRIMARY,
  ICON,
  INITIALS,
  ROW_SUB,
  ROW_TITLE,
  WarnBanner,
} from '../../../_components/ui';
import { setAutoApproveAction } from '../_lib/server/server-actions';

// A native checkbox drawn as a switch, so keyboard and screen readers get a real control
export const SWITCH =
  "bg-line-strong checked:bg-brand before:shadow-elev-1 focus-visible:outline-ring relative h-8 w-[52px] shrink-0 cursor-pointer appearance-none rounded-full transition-colors before:absolute before:top-[3px] before:left-[3px] before:size-[26px] before:rounded-full before:bg-white before:transition-transform before:content-[''] checked:before:translate-x-5 focus-visible:outline-2 focus-visible:outline-offset-2 disabled:opacity-60 motion-reduce:transition-none motion-reduce:before:transition-none";

export const KEEPS = ['audit', 'card', 'waiting', 'review'] as const;

export function KeepsList({
  keys,
}: {
  keys: readonly (typeof KEEPS)[number][];
}) {
  const t = useTranslations('askMu.appSettings.keeps');

  return (
    <ul className={'m-0 flex list-none flex-col gap-2 p-0'}>
      {keys.map((key) => (
        <li
          className={
            'text-ink-muted flex items-start gap-2 text-sm leading-[22px]'
          }
          key={key}
        >
          <Check
            {...ICON}
            className={'text-success mt-[3px] size-4 shrink-0'}
          />
          {t(key)}
        </li>
      ))}
    </ul>
  );
}

/** Turning it on asks first; turning it off is the safe way, so it happens at once. */
export function AutoApproveSwitch({ on }: { on: boolean }) {
  const t = useTranslations('askMu');
  const id = useId();
  const [confirming, setConfirming] = useState(false);

  const action = useAction(setAutoApproveAction, {
    onError: ({ error }) => {
      toast.error(t(`errors.${error.serverError ?? 'ask_mu_unknown'}`));
    },
    onSuccess: ({ input }) => {
      setConfirming(false);
      toast.success(
        t(input.on ? 'appSettings.onToast' : 'appSettings.offToast'),
      );
    },
  });

  return (
    <>
      <label className={'flex cursor-pointer items-center gap-3'} htmlFor={id}>
        <span aria-hidden className={INITIALS}>
          <ListChecks {...ICON} className={'size-5'} />
        </span>

        <span className={'flex min-w-0 flex-1 flex-col gap-0.5'}>
          <span className={ROW_TITLE}>{t('appSettings.autoTitle')}</span>
          <span className={ROW_SUB}>{t('appSettings.autoSub')}</span>
        </span>

        {/* Checked follows the saved state; the page refreshes after the action */}
        <input
          checked={on}
          className={SWITCH}
          data-test={'auto-approve-switch'}
          disabled={action.isPending}
          id={id}
          onChange={() =>
            on ? action.execute({ on: false }) : setConfirming(true)
          }
          role={'switch'}
          type={'checkbox'}
        />
      </label>

      <Sheet
        closeLabel={t('appSettings.cancel')}
        data-test={'auto-approve-confirm'}
        onClose={() => setConfirming(false)}
        open={confirming}
        title={t('appSettings.confirmTitle')}
      >
        <WarnBanner>{t('appSettings.confirmText')}</WarnBanner>

        <KeepsList keys={KEEPS.slice(0, 3)} />

        <button
          className={BUTTON_PRIMARY}
          data-test={'auto-approve-turn-on'}
          disabled={action.isPending}
          onClick={() => action.execute({ on: true })}
          type={'button'}
        >
          {t('appSettings.turnOn')}
        </button>

        <button
          className={BUTTON_GHOST}
          onClick={() => setConfirming(false)}
          type={'button'}
        >
          {t('appSettings.cancel')}
        </button>
      </Sheet>
    </>
  );
}
