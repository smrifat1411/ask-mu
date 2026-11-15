import { getTranslations } from 'next-intl/server';

import { ContentScreen } from './_components/content-sections';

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
    <ContentScreen
      kind={'admission'}
      topic={(await searchParams).topic?.toString()}
    />
  );
}

export default AdmissionPage;
