import { redirect } from 'next/navigation';

import { LogOut } from 'lucide-react';
import { getTranslations } from 'next-intl/server';

import pathsConfig from '~/config/paths.config';
import { loadAskMuProfile } from '~/lib/server/ask-mu-profile';

import { AppPage } from '../../_components/app-page';
import { ICON } from '../../_components/ui';
import { SignOutButton } from '../_components/sign-out-button';
import { OnboardingForm } from './_components/onboarding-form';
import { JOINABLE_ROLES } from './_lib/onboarding.schema';

export const generateMetadata = async () => {
  const t = await getTranslations('askMu.onboarding');

  return { title: t('title') };
};

async function OnboardingPage() {
  const [profile, t] = await Promise.all([
    loadAskMuProfile(),
    getTranslations('askMu'),
  ]);

  if (profile.onboarded_at && profile.status !== 'rejected') {
    redirect(pathsConfig.app.home);
  }

  const role = JOINABLE_ROLES.find((item) => item === profile.role);

  // A first visit has no Account to go back to, so the bar offers sign out instead
  return (
    <AppPage
      actions={
        profile.onboarded_at ? null : (
          <SignOutButton
            aria-label={t('account.signOut')}
            className={
              'active:bg-brand-soft grid size-11 shrink-0 place-items-center rounded-full'
            }
          >
            <LogOut {...ICON} className={'size-5'} />
          </SignOutButton>
        )
      }
      backHref={profile.onboarded_at ? pathsConfig.app.home : undefined}
      description={t('onboarding.description')}
      title={t('onboarding.title')}
    >
      <OnboardingForm
        defaultValues={{
          role: role ?? 'student',
          department: profile.department ?? undefined,
          studentId: profile.student_id ?? '',
          batch: profile.batch ?? '',
          consent: false,
        }}
      />
    </AppPage>
  );
}

export default OnboardingPage;
