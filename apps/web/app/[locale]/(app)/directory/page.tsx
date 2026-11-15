import { getTranslations } from 'next-intl/server';

import { parseContentParams } from '../admission/_lib/content-params';
import { DirectoryScreen } from './_components/directory-entries';

export const generateMetadata = async () => {
  const t = await getTranslations('askMu.directory');

  return { title: t('title'), description: t('tagline') };
};

async function DirectoryPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  return <DirectoryScreen params={parseContentParams(await searchParams)} />;
}

export default DirectoryPage;
