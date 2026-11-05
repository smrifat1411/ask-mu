'use client';

import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@kit/ui/card';
import { LoadingOverlay } from '@kit/ui/loading-overlay';
import { Trans } from '@kit/ui/trans';

import { usePersonalAccountData } from '../../hooks/use-personal-account-data';
import { AccountDangerZone } from './account-danger-zone';
import { UpdateAccountDetailsFormContainer } from './update-account-details-form-container';

export function PersonalAccountSettingsContainer(props: { userId: string }) {
  const user = usePersonalAccountData(props.userId);

  if (!user.data || user.isPending) {
    return <LoadingOverlay fullPage />;
  }

  return (
    <div className={'flex w-full flex-col space-y-4 pb-32'}>
      <Card>
        <CardHeader>
          <CardTitle>
            <Trans i18nKey={'account.name'} />
          </CardTitle>

          <CardDescription>
            <Trans i18nKey={'account.nameDescription'} />
          </CardDescription>
        </CardHeader>

        <CardContent>
          <UpdateAccountDetailsFormContainer user={user.data} />
        </CardContent>
      </Card>

      <Card className={'border-destructive'}>
        <CardHeader>
          <CardTitle>
            <Trans i18nKey={'account.dangerZone'} />
          </CardTitle>

          <CardDescription>
            <Trans i18nKey={'account.dangerZoneDescription'} />
          </CardDescription>
        </CardHeader>

        <CardContent>
          <AccountDangerZone />
        </CardContent>
      </Card>
    </div>
  );
}
