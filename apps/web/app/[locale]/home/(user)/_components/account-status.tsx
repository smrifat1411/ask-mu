import Link from 'next/link';

import { Button } from '@kit/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@kit/ui/card';
import { Trans } from '@kit/ui/trans';

import pathsConfig from '~/config/paths.config';
import type { loadAskMuProfile } from '~/lib/server/ask-mu-profile';

type Profile = Awaited<ReturnType<typeof loadAskMuProfile>>;

export function AccountStatus({ profile }: { profile: Profile }) {
  const { status } = profile;

  return (
    <Card className={'max-w-xl'} data-test={`account-status-${status}`}>
      <CardHeader>
        <CardTitle>
          <Trans i18nKey={`askMu.status.${status}.title`} />
        </CardTitle>

        <CardDescription>
          <StatusMessage profile={profile} />
        </CardDescription>
      </CardHeader>

      <CardContent className={'flex flex-col gap-4'}>
        <dl className={'grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 text-sm'}>
          <Detail label={'role'}>
            <Trans i18nKey={`askMu.roles.${profile.role}`} />
          </Detail>

          {profile.department ? (
            <Detail label={'department'}>
              <Trans i18nKey={`askMu.departments.${profile.department}`} />
            </Detail>
          ) : null}

          {profile.batch ? (
            <Detail label={'batch'}>{profile.batch}</Detail>
          ) : null}

          {profile.student_id ? (
            <Detail label={'studentId'}>{profile.student_id}</Detail>
          ) : null}
        </dl>

        {status === 'rejected' ? (
          <Button
            className={'w-fit'}
            nativeButton={false}
            render={<Link href={pathsConfig.app.onboarding} />}
            data-test={'account-status-resubmit'}
          >
            <Trans i18nKey={'askMu.status.rejected.resubmit'} />
          </Button>
        ) : null}
      </CardContent>
    </Card>
  );
}

function StatusMessage({ profile }: { profile: Profile }) {
  if (profile.status !== 'pending') {
    return <Trans i18nKey={`askMu.status.${profile.status}.description`} />;
  }

  return (
    <>
      <Trans
        i18nKey={
          profile.role === 'student'
            ? 'askMu.status.pending.student'
            : 'askMu.status.pending.other'
        }
      />{' '}
      <Trans i18nKey={'askMu.status.pending.wrongDetails'} />
    </>
  );
}

function Detail({
  label,
  children,
}: React.PropsWithChildren<{ label: string }>) {
  return (
    <>
      <dt className={'text-muted-foreground'}>
        <Trans i18nKey={`askMu.profile.${label}`} />
      </dt>

      <dd>{children}</dd>
    </>
  );
}
