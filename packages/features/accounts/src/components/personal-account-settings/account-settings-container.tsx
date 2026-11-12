'use client';

import { LoadingOverlay } from '@kit/ui/loading-overlay';
import { Trans } from '@kit/ui/trans';

import { usePersonalAccountData } from '../../hooks/use-personal-account-data';
import { AccountDangerZone } from './account-danger-zone';
import { UpdateAccountDetailsFormContainer } from './update-account-details-form-container';

// Children sit between the name card and the danger zone (the password card)
export function PersonalAccountSettingsContainer(
  props: React.PropsWithChildren<{ userId: string }>,
) {
  const user = usePersonalAccountData(props.userId);

  if (!user.data || user.isPending) {
    return <LoadingOverlay fullPage />;
  }

  // Sized to the app's design system: 48 px fields and buttons, cards on the tokens
  return (
    <div
      className={
        'flex w-full flex-col gap-3.5 [&_[data-slot=button]]:h-12 [&_[data-slot=button]]:rounded-[14px] [&_[data-slot=button]]:text-[15px] [&_[data-slot=input-group]]:h-12 [&_[data-slot=input-group]]:rounded-[8px] [&_input]:text-base'
      }
    >
      <section
        className={
          'border-line bg-surface-raised shadow-elev-1 flex flex-col gap-3 rounded-[14px] border p-4'
        }
      >
        <div className={'flex flex-col gap-1'}>
          <h2 className={'text-[15px] leading-[22px] font-semibold'}>
            <Trans i18nKey={'account.name'} />
          </h2>

          <p className={'text-ink-muted text-[13px] leading-[18px]'}>
            <Trans i18nKey={'account.nameDescription'} />
          </p>
        </div>

        <UpdateAccountDetailsFormContainer user={user.data} />
      </section>

      {props.children}

      <AccountDangerZone />
    </div>
  );
}
