import { Trans } from '@kit/ui/trans';

import pathsConfig from '~/config/paths.config';

import { AppPage } from '../../_components/app-page';

function UserSettingsLayout({ children }: React.PropsWithChildren) {
  return (
    <AppPage
      backHref={pathsConfig.app.home}
      title={<Trans i18nKey={'askMu.account.settings'} />}
    >
      {children}
    </AppPage>
  );
}

export default UserSettingsLayout;
