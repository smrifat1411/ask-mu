import Link from 'next/link';

import { getTranslations } from 'next-intl/server';

import { SignInMethodsContainer } from '@kit/auth/sign-in';
import { getSafeRedirectPath } from '@kit/shared/utils';
import { Heading } from '@kit/ui/heading';
import { Trans } from '@kit/ui/trans';

import authConfig from '~/config/auth.config';
import pathsConfig from '~/config/paths.config';

interface SignInPageProps {
  searchParams: Promise<{
    next?: string;
  }>;
}

export const generateMetadata = async () => {
  const t = await getTranslations('auth');

  return {
    title: t('signIn'),
  };
};

async function SignInPage({ searchParams }: SignInPageProps) {
  const { next } = await searchParams;
  const t = await getTranslations('askMu.privacy');

  const paths = {
    callback: pathsConfig.auth.callback,
    returnPath: getSafeRedirectPath(next, pathsConfig.app.home),
  };

  return (
    <>
      <div className={'flex flex-col items-center gap-1.5'}>
        <Heading level={4} className={'tracking-tight'}>
          <Trans i18nKey={'auth.signInHeading'} />
        </Heading>

        <p className={'text-muted-foreground text-sm'}>
          <Trans i18nKey={'auth.signInSubheading'} />
        </p>
      </div>

      <SignInMethodsContainer paths={paths} providers={authConfig.providers} />

      <p className={'text-muted-foreground text-center text-xs'}>
        {t('signInNote')}{' '}
        <Link
          className={'underline underline-offset-4'}
          data-test={'sign-in-privacy'}
          href={pathsConfig.app.privacy}
        >
          {t('signInLink')}
        </Link>
        .
      </p>
    </>
  );
}

export default SignInPage;
