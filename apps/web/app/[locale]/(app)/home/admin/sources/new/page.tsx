import { notFound } from 'next/navigation';

import { getTranslations } from 'next-intl/server';

import pathsConfig from '~/config/paths.config';
import { isAdmin, loadAskMuProfile } from '~/lib/server/ask-mu-profile';

import { AppPage } from '../../../../_components/app-page';
import { AddSourceForm } from '../../_components/add-source-form';

export const generateMetadata = async () => {
  const t = await getTranslations('askMu.admin');

  return { title: t('addSourceTitle') };
};

// Add a source (Batch 24): test it, then save. The collectors pick it up from the database.
async function AddSourcePage() {
  const profile = await loadAskMuProfile();

  if (!isAdmin(profile)) {
    notFound();
  }

  const t = await getTranslations('askMu.admin');

  return (
    <AppPage
      backHref={pathsConfig.app.adminSources}
      description={t('addSourceDescription')}
      title={t('addSourceTitle')}
      wide
    >
      <AddSourceForm />
    </AppPage>
  );
}

export default AddSourcePage;
