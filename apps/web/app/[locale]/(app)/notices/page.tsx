import { Suspense } from 'react';

import Link from 'next/link';

import { Plus } from 'lucide-react';
import { getTranslations } from 'next-intl/server';

import { Button } from '@kit/ui/button';
import { Trans } from '@kit/ui/trans';

import pathsConfig from '~/config/paths.config';
import {
  canPostNotice,
  loadOptionalProfile,
} from '~/lib/server/ask-mu-profile';

import { NoticeFeed, NoticeFeedSkeleton } from './_components/notice-feed';
import { NoticeFilters } from './_components/notice-filters';
import { SourcesBehind } from './_components/sources-behind';
import { parseNoticeFilters } from './_lib/notice-filters';

export const generateMetadata = async () => {
  const t = await getTranslations('askMu.notices');

  return { title: t('title'), description: t('tagline') };
};

async function NoticesPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const filters = parseNoticeFilters(await searchParams);
  const profile = await loadOptionalProfile();

  return (
    <>
      <section className={'bg-brand text-brand-foreground'}>
        <div className={'mx-auto flex max-w-3xl flex-col gap-5 px-4 pt-6 pb-5'}>
          <div className={'flex items-end justify-between gap-4'}>
            <div className={'flex flex-col gap-2'}>
              <h1
                className={
                  'text-6xl leading-none font-bold font-stretch-condensed md:text-7xl'
                }
              >
                <Trans i18nKey={'askMu.notices.title'} />
              </h1>

              <p className={'text-brand-muted'}>
                <Trans i18nKey={'askMu.notices.tagline'} />
              </p>
            </div>

            {profile && canPostNotice(profile) ? (
              <Button
                data-test={'notice-add'}
                nativeButton={false}
                render={<Link href={pathsConfig.app.addNotice} />}
                size={'sm'}
                variant={'secondary'}
              >
                <Plus aria-hidden className={'size-4'} />

                <Trans i18nKey={'askMu.notices.add'} />
              </Button>
            ) : null}
          </div>

          <NoticeFilters filters={filters} />
        </div>
      </section>

      <div className={'mx-auto w-full max-w-3xl px-4 py-6'}>
        <Suspense fallback={null}>
          <SourcesBehind />
        </Suspense>

        <Suspense
          fallback={<NoticeFeedSkeleton />}
          key={JSON.stringify(filters)}
        >
          <NoticeFeed filters={filters} />
        </Suspense>
      </div>
    </>
  );
}

export default NoticesPage;
