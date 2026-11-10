import { redirect } from 'next/navigation';

import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@kit/ui/card';
import { Trans } from '@kit/ui/trans';

import pathsConfig from '~/config/paths.config';
import { loadAskMuProfile } from '~/lib/server/ask-mu-profile';

import { OnboardingForm } from './_components/onboarding-form';
import { JOINABLE_ROLES } from './_lib/onboarding.schema';

async function OnboardingPage() {
  const profile = await loadAskMuProfile();

  if (profile.onboarded_at && profile.status !== 'rejected') {
    redirect(pathsConfig.app.home);
  }

  const role = JOINABLE_ROLES.find((item) => item === profile.role);

  return (
    <div className={'flex flex-1 flex-col items-center px-4 py-8'}>
      <Card className={'w-full max-w-md'}>
        <CardHeader>
          <CardTitle>
            <Trans i18nKey={'askMu.onboarding.title'} />
          </CardTitle>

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
  );
}

export default OnboardingPage;
