import Form from 'next/form';

import { getLocale, getTranslations } from 'next-intl/server';

import { Link, getPathname } from '@kit/i18n/navigation';

import pathsConfig from '~/config/paths.config';

import {
  BUTTON_GHOST,
  BUTTON_PRIMARY,
  ChipNav,
  INPUT,
  LABEL,
  SearchField,
} from '../../_components/ui';
import {
  CATEGORY_CHIPS,
  DEPARTMENTS,
  NoticeFilters as Filters,
  hasSheetFilters,
  noticesHref,
} from '../_lib/notice-filters';
import { FilterSheet } from './filter-sheet';

/**
 * The URL holds all filter state, so a filtered view can be shared and the back button
 * works. Plain GET forms need no client state, and the search works before JavaScript
 * loads on a slow phone. Each form carries the other filters as hidden fields.
 */
export async function NoticeSearch({ filters }: { filters: Filters }) {
  const [t, action] = await Promise.all([
    getTranslations('askMu.notices'),
    formAction(),
  ]);

  return (
    <>
      <Form action={action} key={filters.q} role={'search'}>
        <Hidden
          filters={filters}
          names={['category', 'department', 'batch', 'from', 'to']}
        />

        <SearchField
          data-test={'notice-search'}
          defaultValue={filters.q}
          label={t('searchPlaceholder')}
          name={'q'}
        />
      </Form>

      <ChipNav
        chips={[undefined, ...CATEGORY_CHIPS].map((category) => ({
          key: `category-${category ?? 'all'}`,
          href: noticesHref(filters, { category }),
          label: category ? t(`categories.${category}`) : t('allCategories'),
          current: filters.category === category,
        }))}
        label={t('categoryLabel')}
      />
    </>
  );
}

export async function NoticeFilterSheet({
  filters,
  className,
}: {
  filters: Filters;
  className?: string;
}) {
  const [t, departments, action] = await Promise.all([
    getTranslations('askMu.notices'),
    getTranslations('askMu.departments'),
    formAction(),
  ]);

  const active = hasSheetFilters(filters);

  return (
    <FilterSheet
      active={active}
      className={className}
      closeLabel={t('close')}
      key={JSON.stringify(filters)}
      label={active ? t('filtersOn') : t('filters')}
      title={t('filters')}
    >
      <Form
        action={action}
        className={'flex flex-col gap-3.5'}
        data-test={'notice-filters'}
      >
        <Hidden filters={filters} names={['q', 'category']} />

        <label className={'flex flex-col gap-1.5'}>
          <span className={LABEL}>{t('department')}</span>

          <select
            className={INPUT}
            data-test={'notice-department'}
            defaultValue={filters.department ?? ''}
            name={'department'}
          >
            <option value={''}>{t('allDepartments')}</option>

            {DEPARTMENTS.map((department) => (
              <option key={department} value={department}>
                {departments(department)}
              </option>
            ))}
          </select>
        </label>

        <label className={'flex flex-col gap-1.5'}>
          <span className={LABEL}>{t('batch')}</span>

          <input
            className={INPUT}
            data-test={'notice-batch'}
            defaultValue={filters.batch}
            inputMode={'numeric'}
            maxLength={3}
            name={'batch'}
            pattern={'[0-9]*'}
            placeholder={t('batchPlaceholder')}
          />
        </label>

        <div className={'grid grid-cols-2 gap-3'}>
          <label className={'flex min-w-0 flex-col gap-1.5'}>
            <span className={LABEL}>{t('from')}</span>

            <input
              className={INPUT}
              data-test={'notice-from'}
              defaultValue={filters.from}
              name={'from'}
              type={'date'}
            />
          </label>

          <label className={'flex min-w-0 flex-col gap-1.5'}>
            <span className={LABEL}>{t('to')}</span>

            <input
              className={INPUT}
              data-test={'notice-to'}
              defaultValue={filters.to}
              name={'to'}
              type={'date'}
            />
          </label>
        </div>

        <button
          className={BUTTON_PRIMARY}
          data-test={'notice-apply'}
          type={'submit'}
        >
          {t('apply')}
        </button>

        {active ? (
          <Link
            className={BUTTON_GHOST}
            data-test={'notice-clear'}
            href={noticesHref({
              ...filters,
              department: undefined,
              batch: undefined,
              from: undefined,
              to: undefined,
            })}
          >
            {t('clear')}
          </Link>
        ) : null}
      </Form>
    </FilterSheet>
  );
}

function Hidden({
  filters,
  names,
}: {
  filters: Filters;
  names: (keyof Omit<Filters, 'page'>)[];
}) {
  return names.map((name) =>
    filters[name] ? (
      <input key={name} name={name} type={'hidden'} value={filters[name]} />
    ) : null,
  );
}

// A plain form action skips locale routing, so it carries the locale itself
async function formAction() {
  return getPathname({
    href: pathsConfig.app.notices,
    locale: await getLocale(),
  });
}
