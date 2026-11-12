import { redirect } from 'next/navigation';

import { requireUser } from '@kit/supabase/require-user';
import { getSupabaseServerClient } from '@kit/supabase/server-client';
import { Card, CardContent, CardDescription, CardHeader } from '@kit/ui/card';
import { Trans } from '@kit/ui/trans';

import pathsConfig from '~/config/paths.config';
import { loadAskMuProfile } from '~/lib/server/ask-mu-profile';

import { AccountMenu } from '../../_components/account-menu';
import { AppBar } from '../../_components/app-bar';
import { OnboardingForm } from './_components/onboarding-form';
import { JOINABLE_ROLES } from './_lib/onboarding.schema';

async function OnboardingPage() {
  const [profile, user] = await Promise.all([
    loadAskMuProfile(),
    requireUser(getSupabaseServerClient()),
  ]);

  if (profile.onboarded_at && profile.status !== 'rejected') {
    redirect(pathsConfig.app.home);
  }

  const role = JOINABLE_ROLES.find((item) => item === profile.role);

  // Signing out must work before the form is sent, so the account menu sits in the bar
  return (
    <>
      <AppBar title={<Trans i18nKey={'askMu.onboarding.title'} />}>
        <AccountMenu user={user.data ?? null} />
      </AppBar>

      <div className={'flex flex-1 flex-col items-center px-4 py-4'}>
        <Card className={'w-full max-w-md'}>
          <CardHeader>
            <CardDescription>
              <Trans i18nKey={'askMu.onboarding.description'} />
            </CardDescription>
          </CardHeader>

          <CardContent>
            <OnboardingForm
              defaultValues={{
                role: role ?? 'student',
                department: profile.department ?? undefined,
                studentId: profile.student_id ?? '',
                batch: profile.batch ?? '',
                consent: false,
              }}
            />
          </CardContent>
        </Card>
      </div>
    </>
  );
}

export default OnboardingPage;
