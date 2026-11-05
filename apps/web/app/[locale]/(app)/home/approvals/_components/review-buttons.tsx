'use client';

import { useTranslations } from 'next-intl';
import { useAction } from 'next-safe-action/hooks';

import { Button } from '@kit/ui/button';
import { toast } from '@kit/ui/sonner';
import { Trans } from '@kit/ui/trans';

import { reviewProfileAction } from '../_lib/server/server-actions';

export function ReviewButtons({ accountId }: { accountId: string }) {
  const t = useTranslations('askMu.errors');

  const { execute, isPending } = useAction(reviewProfileAction, {
    onError: ({ error }) => {
      toast.error(t(error.serverError ?? 'ask_mu_unknown'));
    },
  });

  return (
    <div className={'flex gap-2'}>
      <Button
        disabled={isPending}
        data-test={'review-approve'}
        onClick={() => execute({ accountId, approve: true })}
      >
        <Trans i18nKey={'askMu.approvals.approve'} />
      </Button>

      <Button
        variant={'outline'}
        disabled={isPending}
        data-test={'review-reject'}
        onClick={() => execute({ accountId, approve: false })}
      >
        <Trans i18nKey={'askMu.approvals.reject'} />
      </Button>
    </div>
  );
}
