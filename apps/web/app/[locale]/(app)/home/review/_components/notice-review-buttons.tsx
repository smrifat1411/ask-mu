'use client';

import { useTranslations } from 'next-intl';
import { useAction } from 'next-safe-action/hooks';

import { toast } from '@kit/ui/sonner';
import { cn } from '@kit/ui/utils';

import { Seal } from '../../../_components/seal';
import { BUTTON_GHOST, BUTTON_PRIMARY, SMALL } from '../../../_components/ui';
import {
  rejectNoticeAction,
  verifyNoticeAction,
} from '../_lib/server/server-actions';

/**
 * Mark Official, and Reject in the Review list. On a notice's own page only Mark Official
 * shows, across the screen.
 */
export function NoticeReviewButtons({
  id,
  onDetail = false,
}: {
  id: string;
  onDetail?: boolean;
}) {
  const t = useTranslations('askMu');

  const onError = ({ error }: { error: { serverError?: string } }) => {
    toast.error(t(`errors.${error.serverError ?? 'ask_mu_unknown'}`));
  };

  const verify = useAction(verifyNoticeAction, {
    onError,
    onSuccess: () => toast.success(t('review.markedOfficial')),
  });
  const reject = useAction(rejectNoticeAction, { onError });
  const busy = verify.isPending || reject.isPending;

  const markOfficial = (
    <button
      className={cn(BUTTON_PRIMARY, !onDetail && SMALL)}
      data-test={'notice-verify'}
      disabled={busy}
      onClick={() => verify.execute({ id })}
      type={'button'}
    >
      <Seal className={'stroke-on-brand'} />
      {t('review.verify')}
    </button>
  );

  if (onDetail) {
    return markOfficial;
  }

  return (
    <div className={'flex flex-wrap gap-2'}>
      {markOfficial}

      <button
        className={cn(BUTTON_GHOST, SMALL)}
        data-test={'notice-reject'}
        disabled={busy}
        onClick={() => reject.execute({ id })}
        type={'button'}
      >
        {t('review.reject')}
      </button>
    </div>
  );
}
