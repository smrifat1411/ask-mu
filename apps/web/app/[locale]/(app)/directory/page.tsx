import { getTranslations } from 'next-intl/server';

import { Trans } from '@kit/ui/trans';

import pathsConfig from '~/config/paths.config';

import { AppPage } from '../_components/app-page';
import { parseContentParams } from '../admission/_lib/content-params';
import {
  DirectoryList,
  DirectoryResults,
} from './_components/directory-entries';
import { DirectorySearch } from './_components/directory-search';

export const generateMetadata = async () => {
  const t = await getTranslations('askMu.directory');

  return { title: t('title'), description: t('tagline') };
};

async function DirectoryPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = parseContentParams(await searchParams);

  return (
    <AppPage
      backHref={pathsConfig.app.chat}
      description={<Trans i18nKey={'askMu.directory.tagline'} />}
      title={<Trans i18nKey={'askMu.directory.title'} />}
    >
      <DirectorySearch params={params} />

      {params.q ? (
        <DirectoryResults query={params.q} />
      ) : (
        <DirectoryList params={params} />
      )}
    </AppPage>
  );
}

export default DirectoryPage;
