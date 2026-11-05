import { TriangleAlert } from 'lucide-react';

import { Alert, AlertDescription, AlertTitle } from '@kit/ui/alert';
import { Trans } from '@kit/ui/trans';

/**
 * @name AuthErrorAlert
 * @param error Supabase's error code, mapped to a message in auth.errors
 */
export function AuthErrorAlert({ error }: { error: Error | null | undefined }) {
  if (!error) {
    return null;
  }

  const errorCode =
    'code' in error && typeof error.code === 'string'
      ? error.code
      : error.message;

  return (
    <Alert variant={'destructive'}>
      <TriangleAlert className={'w-4'} />

      <AlertTitle>
        <Trans i18nKey={`auth.errorAlertHeading`} />
      </AlertTitle>

      <AlertDescription data-test={'auth-error-message'}>
        <Trans
          i18nKey={`auth.errors.${errorCode}`}
          defaults={<Trans i18nKey="auth.errors.default" />}
        />
      </AlertDescription>
    </Alert>
  );
}
