import { use } from 'react';

import { getTranslations } from 'next-intl/server';

import { PersonalAccountSettingsContainer } from '@kit/accounts/personal-account-settings';

import { requireUserInServerComponent } from '~/lib/server/require-user-in-server-component';

export const generateMetadata = async () => {
  const t = await getTranslations('account');
  const title = t('settingsTab');

  return {
    title,
  };
};

function PersonalAccountSettingsPage() {
  const user = use(requireUserInServerComponent());

  return (
    <div className={'flex w-full flex-1 flex-col lg:max-w-2xl'}>
      <PersonalAccountSettingsContainer userId={user.id} />
    </div>
  );
}

export default PersonalAccountSettingsPage;
