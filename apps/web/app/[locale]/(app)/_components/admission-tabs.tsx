import { useTranslations } from 'next-intl';

import pathsConfig from '~/config/paths.config';

import { TabNav } from './ui';

const TABS = [
  { key: 'admission', href: pathsConfig.app.admission },
  { key: 'services', href: pathsConfig.app.services },
] as const;

/** Services lives under Admission: two pages, one tab strip. */
export function AdmissionTabs({
  current,
}: {
  current: 'admission' | 'services';
}) {
  const t = useTranslations('askMu.nav');

  return (
    <TabNav
      label={t('admission')}
      tabs={TABS.map(({ key, href }) => ({
        key,
        href,
        label: t(key),
        current: current === key,
      }))}
    />
  );
}
