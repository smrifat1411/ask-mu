import { notFound } from 'next/navigation';

import { NoticeHub } from '../_components/notice-hub';
import { parseNoticeFilters } from '../_lib/notice-filters';
import { loadNotice } from '../_lib/server/notices.loader';

type Props = {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

export const generateMetadata = async ({ params }: Props) => {
  const notice = await loadNotice((await params).id);

  return { title: notice?.title };
};

async function NoticePage({ params, searchParams }: Props) {
  const notice = await loadNotice((await params).id);

  if (!notice) {
    notFound();
  }

  return (
    <NoticeHub
      filters={parseNoticeFilters(await searchParams)}
      notice={notice}
    />
  );
}

export default NoticePage;
