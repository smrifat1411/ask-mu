import Link from 'next/link';

import { Alert, AlertDescription, AlertTitle } from '@kit/ui/alert';
import { alertExtras } from '@kit/ui/alert-extras';
import { Button } from '@kit/ui/button';
import { Trans } from '@kit/ui/trans';

import pathsConfig from '~/config/paths.config';

import { AppPage } from '../../../(app)/_components/app-page';

interface AuthCallbackErrorPageProps {
  searchParams: Promise<{
    error: string;
  }>;
}

async function AuthCallbackErrorPage(props: AuthCallbackErrorPageProps) {
  const { error } = await props.searchParams;

  return (
    <AppPage title={<Trans i18nKey={'auth.signIn'} />}>
      <Alert className={alertExtras.warning}>
        <AlertTitle>
          <Trans i18nKey={'auth.authenticationErrorAlertHeading'} />
        </AlertTitle>

        <AlertDescription>
          <Trans i18nKey={error ?? 'auth.authenticationErrorAlertBody'} />
        </AlertDescription>
      </Alert>

      <Button
        className={'w-full'}
        render={
          <Link href={pathsConfig.auth.signIn}>
            <Trans i18nKey={'auth.signIn'} />
          </Link>
        }
      />
    </AppPage>
  );
}

export default AuthCallbackErrorPage;
