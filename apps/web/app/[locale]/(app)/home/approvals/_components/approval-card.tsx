'use client';

import { useState } from 'react';

import { useRouter } from 'next/navigation';

import { Check, X } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useAction } from 'next-safe-action/hooks';

import { toast } from '@kit/ui/sonner';
import { cn } from '@kit/ui/utils';

import { DoelLottie } from '~/components/doel';

import {
  BUTTON_DANGER,
  BUTTON_PRIMARY,
  CARD,
  Facts,
  ICON,
  INITIALS,
  SMALL,
  WarnBanner,
} from '../../../_components/ui';
import { reviewProfileAction } from '../_lib/server/server-actions';

export type Person = {
  account_id: string;
  name: string;
  email: string;
  initials: string;
  ago: string;
  facts: { label: string; value: string }[];
  duplicate: boolean;
};

/** One request. Approve plays Doel's success for a moment, then the list refreshes. */
export function ApprovalCard({ person }: { person: Person }) {
  const t = useTranslations('askMu');
  const router = useRouter();
  const [approved, setApproved] = useState(false);

  const { execute, isPending } = useAction(reviewProfileAction, {
    onError: ({ error }) => {
      toast.error(t(`errors.${error.serverError ?? 'ask_mu_unknown'}`));
    },
    onSuccess: ({ input }) => {
      if (!input.approve) {
        toast.success(t('approvals.rejectedToast'));
        router.refresh();

        return;
      }

      setApproved(true);

      const reduced = window.matchMedia(
        '(prefers-reduced-motion: reduce)',
      ).matches;

      setTimeout(
        () => {
          toast.success(t('approvals.approvedToast'));
          router.refresh();
        },
        reduced ? 400 : 1100,
      );
    },
  });

  if (approved) {
    return (
      <article
        aria-live={'polite'}
        className={cn(CARD, 'flex flex-col items-center gap-2 p-4 text-center')}
        data-test={'approval-done'}
      >
        <DoelLottie className={'size-[88px]'} mood={'success'} />

        <p className={'text-base leading-6 font-semibold'}>
          {t('approvals.approvedName', { name: person.name })}
        </p>
      </article>
    );
  }

  return (
    <article
      className={cn(CARD, 'flex flex-col gap-3 p-4')}
      data-test={'approval-card'}
    >
      <div className={'flex min-w-0 items-center gap-3'}>
        <span aria-hidden className={INITIALS}>
          {person.initials}
        </span>

        <div className={'min-w-0 flex-1'}>
          <h2 className={'text-base leading-6 font-semibold'}>{person.name}</h2>

          <p
            className={
              'text-ink-muted text-[13px] leading-[18px] wrap-anywhere'
            }
          >
            {person.email} · {person.ago}
          </p>
        </div>
      </div>

      <Facts items={person.facts} wide={person.facts.length === 2} />

      {person.duplicate ? (
        <WarnBanner data-test={'approval-duplicate'}>
          {t('approvals.duplicate')}
        </WarnBanner>
      ) : null}

      <div className={'grid grid-cols-2 gap-2'}>
        <button
          className={cn(BUTTON_DANGER, SMALL, 'w-full')}
          data-test={'review-reject'}
          disabled={isPending}
          onClick={() =>
            execute({ accountId: person.account_id, approve: false })
          }
          type={'button'}
        >
          <X {...ICON} className={'size-[18px]'} />
          {t('approvals.reject')}
        </button>

        <button
          className={cn(BUTTON_PRIMARY, SMALL, 'w-full')}
          data-test={'review-approve'}
          disabled={isPending}
          onClick={() =>
            execute({ accountId: person.account_id, approve: true })
          }
          type={'button'}
        >
          <Check {...ICON} className={'size-[18px]'} />
          {t('approvals.approve')}
        </button>
      </div>
    </article>
  );
}
