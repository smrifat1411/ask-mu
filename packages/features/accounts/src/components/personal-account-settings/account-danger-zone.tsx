'use client';

import { useState } from 'react';

import { TriangleAlert } from 'lucide-react';
import { useAction } from 'next-safe-action/hooks';

import { Alert, AlertDescription, AlertTitle } from '@kit/ui/alert';
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@kit/ui/alert-dialog';
import { Button } from '@kit/ui/button';
import { Input } from '@kit/ui/input';
import { Label } from '@kit/ui/label';
import { Trans } from '@kit/ui/trans';

import { DELETE_CONFIRMATION_WORD } from '../../schema/delete-personal-account.schema';
import { deletePersonalAccountAction } from '../../server/personal-accounts-server-actions';

export function AccountDangerZone() {
  return (
    <div className={'flex flex-col space-y-4'}>
      <div className={'flex flex-col space-y-1'}>
        <span className={'text-sm font-medium'}>
          <Trans i18nKey={'account.deleteAccount'} />
        </span>

        <p className={'text-muted-foreground text-sm'}>
          <Trans i18nKey={'account.deleteAccountDescription'} />
        </p>
      </div>

      <div>
        <AlertDialog>
          <AlertDialogTrigger
            render={
              <Button
                data-test={'delete-account-button'}
                variant={'destructive'}
              >
                <Trans i18nKey={'account.deleteAccount'} />
              </Button>
            }
          />

          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>
                <Trans i18nKey={'account.deleteAccount'} />
              </AlertDialogTitle>
            </AlertDialogHeader>

            <DeleteAccountForm />
          </AlertDialogContent>
        </AlertDialog>
      </div>
    </div>
  );
}

function DeleteAccountForm() {
  const { execute, isPending, hasErrored } = useAction(
    deletePersonalAccountAction,
  );

  const [word, setWord] = useState('');

  return (
    <form
      data-test={'delete-account-form'}
      onSubmit={(event) => {
        event.preventDefault();

        // The server checks this word again, so the disabled button is only a hint
        execute({ confirmation: word as typeof DELETE_CONFIRMATION_WORD });
      }}
      className={'flex flex-col space-y-4'}
    >
      <p
        className={
          'border-destructive text-destructive rounded-md border p-4 text-sm'
        }
      >
        <Trans i18nKey={'account.deleteAccountDescription'} />
      </p>

      <div className={'flex flex-col space-y-2'}>
        <Label htmlFor={'delete-confirmation'}>
          <Trans
            i18nKey={'account.deleteConfirmationLabel'}
            values={{ word: DELETE_CONFIRMATION_WORD }}
          />
        </Label>

        <Input
          id={'delete-confirmation'}
          data-test={'delete-confirmation-input'}
          autoComplete={'off'}
          value={word}
          onChange={(event) => setWord(event.target.value)}
        />
      </div>

      {hasErrored ? (
        <Alert data-test={'delete-account-error'} variant={'destructive'}>
          <TriangleAlert className={'h-4'} />

          <AlertTitle>
            <Trans i18nKey={'account.deleteAccountErrorHeading'} />
          </AlertTitle>

          <AlertDescription>
            <Trans i18nKey={'common.genericError'} />
          </AlertDescription>
        </Alert>
      ) : null}

      <AlertDialogFooter>
        <AlertDialogCancel>
          <Trans i18nKey={'common.cancel'} />
        </AlertDialogCancel>

        <Button
          data-test={'confirm-delete-account-button'}
          type={'submit'}
          disabled={isPending || word !== DELETE_CONFIRMATION_WORD}
          variant={'destructive'}
        >
          {isPending ? (
            <Trans i18nKey={'account.deletingAccount'} />
          ) : (
            <Trans i18nKey={'account.deleteAccount'} />
          )}
        </Button>
      </AlertDialogFooter>
    </form>
  );
}
