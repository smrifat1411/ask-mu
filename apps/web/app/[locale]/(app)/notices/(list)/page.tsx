import { getTranslations } from 'next-intl/server';

import { NoticeHub } from '../_components/notice-hub';
import { parseNoticeFilters } from '../_lib/notice-filters';

export const generateMetadata = async () => {
  const t = await getTranslations('askMu.notices');

  return { title: t('title'), description: t('tagline') };
};

async function NoticesPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  return <NoticeHub filters={parseNoticeFilters(await searchParams)} />;
}

export default NoticesPage;
