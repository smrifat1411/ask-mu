'use client';

import { useTranslations } from 'next-intl';
import { useAction } from 'next-safe-action/hooks';

import { Button } from '@kit/ui/button';
import { toast } from '@kit/ui/sonner';

import {
  rejectNoticeAction,
  verifyNoticeAction,
} from '../_lib/server/server-actions';

export function NoticeReviewButtons({ id }: { id: string }) {
  const t = useTranslations('askMu');

  const onError = ({ error }: { error: { serverError?: string } }) => {
    toast.error(t(`errors.${error.serverError ?? 'ask_mu_unknown'}`));
  };

  const verify = useAction(verifyNoticeAction, { onError });
  const reject = useAction(rejectNoticeAction, { onError });
  const busy = verify.isPending || reject.isPending;

  return (
    <div className={'flex flex-wrap gap-2'}>
      <Button
        data-test={'notice-verify'}
        disabled={busy}
        onClick={() => verify.execute({ id })}
      >
        {t('review.verify')}
      </Button>

      <Button
        data-test={'notice-reject'}
        disabled={busy}
        variant={'ghost'}
        onClick={() => reject.execute({ id })}
      >
        {t('review.reject')}
      </Button>
    </div>
  );
}
