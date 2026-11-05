import { Trans } from '@kit/ui/trans';

import { AppPage } from '../../_components/app-page';

function UserSettingsLayout({ children }: React.PropsWithChildren) {
  return (
    <AppPage title={<Trans i18nKey={'common.routes.settings'} />}>
      {children}
    </AppPage>
  );
}

export default UserSettingsLayout;
