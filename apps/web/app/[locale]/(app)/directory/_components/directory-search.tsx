import Form from 'next/form';

import { useLocale, useTranslations } from 'next-intl';

import { getPathname } from '@kit/i18n/navigation';

import pathsConfig from '~/config/paths.config';

import { SearchField } from '../../_components/ui';
import { ContentParams } from '../../admission/_lib/content-params';

// A plain GET form, like the notice search: the URL holds the state, and it works
// before JavaScript loads. The key resets the field when the URL changes. Not async, so
// the route's loading.tsx can draw it too.
export function DirectorySearch({ params }: { params: ContentParams }) {
  const t = useTranslations('askMu.directory');
  const locale = useLocale();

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
