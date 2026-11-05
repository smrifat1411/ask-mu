import Form from 'next/form';
import Link from 'next/link';

import { ChevronDown, Search } from 'lucide-react';
import { getTranslations } from 'next-intl/server';

import { Button } from '@kit/ui/button';
import { Input } from '@kit/ui/input';
import { NativeSelect, NativeSelectOption } from '@kit/ui/native-select';
import { Trans } from '@kit/ui/trans';
import { cn } from '@kit/ui/utils';

import pathsConfig from '~/config/paths.config';

import {
  DEPARTMENTS,
  NOTICE_CATEGORIES,
  NoticeFilters as Filters,
  noticesHref,
} from '../_lib/notice-filters';

/**
 * The URL holds all filter state, so a filtered view can be shared and the back
 * button works. A plain GET form needs no client state, and it works before
 * JavaScript loads on a slow phone. The key resets the fields when the URL changes.
 */
export async function NoticeFilters({ filters }: { filters: Filters }) {
  const t = await getTranslations('askMu');
  const hasDetails = Boolean(
    filters.department || filters.batch || filters.from || filters.to,
  );

  return (
    <div className={'flex flex-col gap-3'}>
      <Form
        action={pathsConfig.app.notices}
        className={'flex flex-col gap-3'}
        data-test={'notice-filters'}
        key={JSON.stringify(filters)}
        role={'search'}
      >
        {filters.category ? (
          <input name={'category'} type={'hidden'} value={filters.category} />
        ) : null}

        <div className={'relative'}>
          <Input
            aria-label={t('notices.searchPlaceholder')}
            className={
              'bg-card dark:bg-card text-card-foreground h-11 rounded-xl pr-11 pl-3.5 text-base'
            }
            data-test={'notice-search'}
            defaultValue={filters.q}
            maxLength={200}
            name={'q'}
            placeholder={t('notices.searchPlaceholder')}
            type={'search'}
          />

          <Button
            aria-label={t('notices.search')}
            className={'text-card-foreground absolute top-1.5 right-1.5'}
            size={'icon'}
            type={'submit'}
            variant={'ghost'}
          >
            <Search aria-hidden className={'size-4'} />
          </Button>
        </div>

        <details className={'group'} open={hasDetails}>
          <summary
            className={
              'text-brand-muted hover:text-brand-foreground inline-flex cursor-pointer list-none items-center gap-1 text-sm [&::-webkit-details-marker]:hidden'
            }
            data-test={'notice-more-filters'}
          >
            <Trans i18nKey={'askMu.notices.moreFilters'} />

            <ChevronDown
              aria-hidden
              className={'size-4 transition-transform group-open:rotate-180'}
            />
          </summary>

          <div
            className={
              'bg-card text-card-foreground mt-2 grid grid-cols-2 gap-3 rounded-xl p-4'
            }
          >
            <label
              className={'col-span-2 flex flex-col gap-1 text-sm sm:col-span-1'}
            >
              <Trans i18nKey={'askMu.notices.department'} />

              <NativeSelect
                className={'w-full'}
                data-test={'notice-department'}
                defaultValue={filters.department ?? ''}
                name={'department'}
              >
                <NativeSelectOption value={''}>
                  {t('notices.allDepartments')}
                </NativeSelectOption>

                {DEPARTMENTS.map((department) => (
                  <NativeSelectOption key={department} value={department}>
                    {t(`departments.${department}`)}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            </label>

            <label
              className={'col-span-2 flex flex-col gap-1 text-sm sm:col-span-1'}
            >
              <Trans i18nKey={'askMu.notices.batch'} />

              <Input
                data-test={'notice-batch'}
                defaultValue={filters.batch}
                inputMode={'numeric'}
                maxLength={3}
                name={'batch'}
                pattern={'[0-9]*'}
                placeholder={t('notices.batchPlaceholder')}
              />
            </label>

            <label className={'flex flex-col gap-1 text-sm'}>
              <Trans i18nKey={'askMu.notices.from'} />

              <Input
                data-test={'notice-from'}
                defaultValue={filters.from}
                name={'from'}
                type={'date'}
              />
            </label>

            <label className={'flex flex-col gap-1 text-sm'}>
              <Trans i18nKey={'askMu.notices.to'} />

              <Input
                data-test={'notice-to'}
                defaultValue={filters.to}
                name={'to'}
                type={'date'}
              />
            </label>

            <div className={'col-span-2 flex items-center gap-3'}>
              <Button data-test={'notice-apply'} type={'submit'}>
                <Trans i18nKey={'askMu.notices.apply'} />
              </Button>

              {hasDetails ? (
                <Link
                  className={'text-sm underline-offset-4 hover:underline'}
                  href={noticesHref({
                    ...filters,
                    department: undefined,
                    batch: undefined,
                    from: undefined,
                    to: undefined,
                  })}
                >
                  <Trans i18nKey={'askMu.notices.clear'} />
                </Link>
              ) : null}
            </div>
          </div>
        </details>
      </Form>

      <nav
        aria-label={t('notices.categoryLabel')}
        className={
          '-mx-4 flex [scrollbar-width:none] gap-2 overflow-x-auto px-4 md:flex-wrap'
        }
      >
        {[undefined, ...NOTICE_CATEGORIES].map((category) => (
          <Link
            aria-current={filters.category === category ? 'page' : undefined}
            className={cn(
              'shrink-0 rounded-full px-3 py-1 text-sm font-medium transition-colors',
              filters.category === category
                ? 'text-brand bg-white'
                : 'text-brand-foreground bg-white/10 hover:bg-white/20',
            )}
            data-test={`notice-category-${category ?? 'all'}`}
            href={noticesHref(filters, { category })}
            key={category ?? 'all'}
          >
            {category
              ? t(`notices.categories.${category}`)
              : t('notices.allCategories')}
          </Link>
        ))}
      </nav>
    </div>
  );
}
