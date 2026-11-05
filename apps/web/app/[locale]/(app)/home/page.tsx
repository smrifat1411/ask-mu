import Link from 'next/link';
import { redirect } from 'next/navigation';

import { ChevronRight, Plus, Settings, UserCheck } from 'lucide-react';
import { getTranslations } from 'next-intl/server';

import { Trans } from '@kit/ui/trans';

import pathsConfig from '~/config/paths.config';
import {
  canPostNotice,
  canReview,
  loadAskMuProfile,
  loadPendingReviews,
} from '~/lib/server/ask-mu-profile';

import { AppPage } from '../_components/app-page';
import { AccountStatus } from './_components/account-status';

export const generateMetadata = async () => {
  const t = await getTranslations('askMu.nav');

  return { title: t('account') };
};

async function UserHomePage() {
  const profile = await loadAskMuProfile();

  if (!profile.onboarded_at) {
    redirect(pathsConfig.app.onboarding);
  }

  const pending = canReview(profile) ? await loadPendingReviews() : [];

  return (
    <AppPage title={<Trans i18nKey={'askMu.nav.account'} />}>
      <AccountStatus profile={profile} />

      <ul className={'bg-card divide-y rounded-2xl'}>
        {pending.length > 0 ? (
          <li data-test={'approvals-waiting'}>
            <ActionLink
              data-test={'approvals-link'}
              href={pathsConfig.app.approvals}
              Icon={UserCheck}
            >
              <Trans
                i18nKey={'askMu.approvals.waiting'}
                values={{ count: pending.length }}
              />
            </ActionLink>
          </li>
        ) : null}

        {canPostNotice(profile) ? (
          <li>
            <ActionLink
              data-test={'add-notice-link'}
              href={pathsConfig.app.addNotice}
              Icon={Plus}
            >
              <Trans i18nKey={'askMu.notices.add'} />
            </ActionLink>
          </li>
        ) : null}

        <li>
          <ActionLink
            href={pathsConfig.app.personalAccountSettings}
            Icon={Settings}
          >
            <Trans i18nKey={'common.routes.settings'} />
          </ActionLink>
        </li>
      </ul>
    </AppPage>
  );
}

function ActionLink({
  href,
  Icon,
  children,
  ...props
}: React.PropsWithChildren<{
  href: string;
  Icon: React.ComponentType<{ className?: string }>;
  'data-test'?: string;
}>) {
  return (
    <Link
      className={
        'hover:bg-accent flex items-center gap-3 px-4 py-3.5 text-sm font-medium first:rounded-t-2xl last:rounded-b-2xl'
      }
      href={href}
      {...props}
    >
      <Icon className={'text-muted-foreground size-5'} />

      <span className={'flex-1'}>{children}</span>

      <ChevronRight className={'text-muted-foreground size-4'} />
    </Link>
  );
}

export default UserHomePage;
