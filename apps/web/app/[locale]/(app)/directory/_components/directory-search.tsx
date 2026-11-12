import Form from 'next/form';

import { getLocale, getTranslations } from 'next-intl/server';

import { getPathname } from '@kit/i18n/navigation';

import pathsConfig from '~/config/paths.config';

import { SearchField } from '../../_components/ui';
import { ContentParams } from '../../admission/_lib/content-params';

// A plain GET form, like the notice search: the URL holds the state, and it works
// before JavaScript loads. The key resets the field when the URL changes.
export async function DirectorySearch({ params }: { params: ContentParams }) {
  const [t, locale] = await Promise.all([
    getTranslations('askMu.directory'),
    getLocale(),
  ]);

  return (
    <Form
      action={getPathname({ href: pathsConfig.app.directory, locale })}
      key={params.q}
      role={'search'}
    >
      <SearchField
        data-test={'directory-search'}
        defaultValue={params.q}
        label={t('searchPlaceholder')}
        name={'q'}
      />
    </Form>
  );
}
