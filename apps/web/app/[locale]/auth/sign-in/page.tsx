import { getTranslations } from 'next-intl/server';

import { getSafeRedirectPath } from '@kit/shared/utils';

import pathsConfig from '~/config/paths.config';

import { SignInScreen } from './_components/sign-in-screen';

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

  return (
    <SignInScreen
      returnPath={getSafeRedirectPath(next, pathsConfig.app.home)}
    />
  );
}

export default SignInPage;
