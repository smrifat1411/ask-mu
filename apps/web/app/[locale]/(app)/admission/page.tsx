import { getTranslations } from 'next-intl/server';

import { Trans } from '@kit/ui/trans';

import pathsConfig from '~/config/paths.config';

import { AppPage } from '../_components/app-page';
import { ContentSections } from './_components/content-sections';
import { parseContentParams } from './_lib/content-params';

const TOPICS = [
  'programmes',
  'eligibility',
  'fees',
  'scholarship',
  'admission_steps',
  'admission_deadline',
];

export const generateMetadata = async () => {
  const t = await getTranslations('askMu.admission');

  return { title: t('title'), description: t('tagline') };
};

async function AdmissionPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  return (
    <AppPage
      description={<Trans i18nKey={'askMu.admission.tagline'} />}
      title={<Trans i18nKey={'askMu.admission.title'} />}
    >
      <ContentSections
        kind={'admission'}
        params={parseContentParams(await searchParams)}
        path={pathsConfig.app.admission}
        topics={TOPICS}
      />
    </AppPage>
  );
}

export default AdmissionPage;
