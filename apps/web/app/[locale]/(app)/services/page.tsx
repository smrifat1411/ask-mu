import { getTranslations } from 'next-intl/server';

import { Trans } from '@kit/ui/trans';

import pathsConfig from '~/config/paths.config';

import { AdmissionTabs } from '../_components/admission-tabs';
import { AppPage } from '../_components/app-page';
import { ContentSections } from '../admission/_components/content-sections';
import { parseContentParams } from '../admission/_lib/content-params';

const TOPICS = [
  'academic_calendar',
  'certificate',
  'transcript',
  'one_stop',
  'library',
  'career',
];

export const generateMetadata = async () => {
  const t = await getTranslations('askMu.services');

  return { title: t('title'), description: t('tagline') };
};

async function ServicesPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  return (
    <AppPage
      description={<Trans i18nKey={'askMu.services.tagline'} />}
      tabs={<AdmissionTabs current={'services'} />}
      title={<Trans i18nKey={'askMu.nav.admission'} />}
    >
      <ContentSections
        kind={'service'}
        params={parseContentParams(await searchParams)}
        path={pathsConfig.app.services}
        topics={TOPICS}
      />
    </AppPage>
  );
}

export default ServicesPage;
