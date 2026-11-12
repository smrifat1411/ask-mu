import { getTranslations } from 'next-intl/server';

import { SignInMethodsContainer } from '@kit/auth/sign-in';
import { Link } from '@kit/i18n/navigation';
import { getSafeRedirectPath } from '@kit/shared/utils';
import { cn } from '@kit/ui/utils';

import { DoelLottie } from '~/components/doel';
import authConfig from '~/config/auth.config';
import pathsConfig from '~/config/paths.config';

import { AppBar } from '../../(app)/_components/app-bar';
import { LanguageSwitch } from '../../(app)/_components/language-switch';
import { BUTTON_GHOST, HINT, LINK } from '../../(app)/_components/ui';

// The kit's sign-in form on the design system's sizes: 48 px fields and buttons, and the
// "or" divider on the page's own surface
const KIT_FORM = cn(
  '[&_[data-slot=input-group]]:border-line-strong [&_[data-slot=input-group]]:bg-surface-raised [&_[data-slot=input-group]]:h-12 [&_[data-slot=input-group]]:rounded-[8px] [&_input]:text-base',
  '[&_[data-slot=button].w-full]:h-12 [&_[data-slot=button].w-full]:rounded-[14px] [&_[data-slot=button].w-full]:text-[15px] [&_[data-slot=button].w-full]:font-semibold',
  '[&_.bg-card]:bg-surface',
);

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
  const t = await getTranslations('askMu');

  const paths = {
    callback: pathsConfig.auth.callback,
    returnPath: getSafeRedirectPath(next, pathsConfig.app.home),
  };

  return (
    <>
      <AppBar band title={'Ask MU'}>
        <LanguageSwitch />
      </AppBar>

      <section
        className={
          'bg-brand-band text-on-band flex flex-col items-center gap-2.5 rounded-b-[28px] px-6 pt-6 pb-9 text-center'
        }
      >
        <span
          className={
            'bg-mascot-plate grid aspect-square w-[120px] place-items-center rounded-full'
          }
        >
          <DoelLottie className={'size-[104px]'} mood={'greet'} />
        </span>

        <h1
          className={
            'text-[30px] leading-9 font-bold tracking-[-0.01em] text-balance'
          }
        >
          {t('signIn.title')}
        </h1>

        <p className={'text-on-band-muted max-w-[34ch] text-sm leading-[22px]'}>
          {t('signIn.text')}
        </p>
      </section>

      <div
        className={
          'mx-auto flex w-full max-w-[480px] flex-col gap-3.5 p-4 md:py-6'
        }
      >
        <div className={KIT_FORM}>
          <SignInMethodsContainer
            paths={paths}
            providers={authConfig.providers}
          />
        </div>

        <Link className={BUTTON_GHOST} href={pathsConfig.app.chat}>
          {t('nav.continueAsGuest')}
        </Link>

        <p className={cn(HINT, 'text-center')}>
          <Link
            className={cn(LINK, 'inline min-h-0')}
            data-test={'sign-in-privacy'}
            href={pathsConfig.app.privacy}
          >
            {t('privacy.signInNote')}
          </Link>
        </p>
      </div>
    </>
  );
}

export default SignInPage;
