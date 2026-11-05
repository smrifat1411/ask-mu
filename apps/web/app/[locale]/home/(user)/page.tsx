import Link from 'next/link';
import { redirect } from 'next/navigation';

import { getTranslations } from 'next-intl/server';

import { Button } from '@kit/ui/button';
import { PageBody } from '@kit/ui/page';
import { Trans } from '@kit/ui/trans';

import pathsConfig from '~/config/paths.config';
import {
  canReview,
  loadAskMuProfile,
  loadPendingReviews,
} from '~/lib/server/ask-mu-profile';

// local imports
import { AccountStatus } from './_components/account-status';
import { HomeLayoutPageHeader } from './_components/home-page-header';

export const generateMetadata = async () => {
  const t = await getTranslations('account');
  const title = t('homePage');

  return {
    title,
  };
};

async function UserHomePage() {
  const profile = await loadAskMuProfile();

  if (!profile.onboarded_at) {
    redirect(pathsConfig.app.onboarding);
  }

  const pending = canReview(profile) ? await loadPendingReviews() : [];

  return (
    <PageBody>
      <HomeLayoutPageHeader
        title={<Trans i18nKey={'common.routes.home'} />}
        description={<Trans i18nKey={'common.homeTabDescription'} />}
      />

      <div className={'flex flex-col gap-4'}>
        <AccountStatus profile={profile} />

        {pending.length > 0 ? (
          <div
            className={'flex max-w-xl items-center justify-between gap-4'}
            data-test={'approvals-waiting'}
          >
            <p className={'text-sm'}>
              <Trans
                i18nKey={'askMu.approvals.waiting'}
                values={{ count: pending.length }}
              />
            </p>

            <Button
              nativeButton={false}
              render={<Link href={pathsConfig.app.approvals} />}
              data-test={'approvals-link'}
            >
              <Trans i18nKey={'askMu.approvals.review'} />
            </Button>
          </div>
        ) : null}
      </div>
    </PageBody>
  );
}

export default UserHomePage;
