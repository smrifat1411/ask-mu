import Form from 'next/form';

import { Search } from 'lucide-react';
import { getTranslations } from 'next-intl/server';

import { Button } from '@kit/ui/button';
import { Input } from '@kit/ui/input';

import pathsConfig from '~/config/paths.config';

import { ContentParams } from '../../admission/_lib/content-params';

// A plain GET form, like the notice search: the URL holds the state, and it works
// before JavaScript loads. The key resets the field when the URL changes.
export async function DirectorySearch({ params }: { params: ContentParams }) {
  const t = await getTranslations('askMu.directory');

  return (
    <Form
      action={pathsConfig.app.directory}
      className={'relative'}
      key={params.q}
      role={'search'}
    >
      {params.lang === 'bn' ? (
        <input name={'lang'} type={'hidden'} value={'bn'} />
      ) : null}

      <Input
        aria-label={t('searchPlaceholder')}
        className={
          'bg-card dark:bg-card h-11 rounded-xl pr-11 pl-3.5 text-base'
        }
        data-test={'directory-search'}
        defaultValue={params.q}
        maxLength={200}
        name={'q'}
        placeholder={t('searchPlaceholder')}
        type={'search'}
      />

      <Button
        aria-label={t('search')}
        className={'absolute top-1.5 right-1.5'}
        size={'icon'}
        type={'submit'}
        variant={'ghost'}
      >
        <Search aria-hidden className={'size-4'} />
      </Button>
    </Form>
  );
}
