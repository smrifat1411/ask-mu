import { getTranslations } from 'next-intl/server';

import { ContentScreen } from '../admission/_components/content-sections';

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
    <ContentScreen
      kind={'service'}
      topic={(await searchParams).topic?.toString()}
    />
  );
}

export default ServicesPage;
