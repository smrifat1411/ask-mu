import { useTranslations } from 'next-intl';

import { SignInMethodsContainer } from '@kit/auth/sign-in';
import { Link } from '@kit/i18n/navigation';
import { Skeleton } from '@kit/ui/skeleton';
import { cn } from '@kit/ui/utils';

import { DoelLottie } from '~/components/doel';
import authConfig from '~/config/auth.config';
import pathsConfig from '~/config/paths.config';

import { AppBar } from '../../../(app)/_components/app-bar';
import { LanguageSwitch } from '../../../(app)/_components/language-switch';
import {
  BUTTON_GHOST,
  HINT,
  LINK,
  Waiting,
} from '../../../(app)/_components/ui';

// The kit's sign-in form on the design system's sizes: 48 px fields and buttons, and the
// "or" divider on the page's own surface
const KIT_FORM = cn(
  '[&_[data-slot=input-group]]:border-line-strong [&_[data-slot=input-group]]:bg-surface-raised [&_[data-slot=input-group]]:h-12 [&_[data-slot=input-group]]:rounded-[8px] [&_input]:text-base',
  '[&_[data-slot=button].w-full]:h-12 [&_[data-slot=button].w-full]:rounded-[14px] [&_[data-slot=button].w-full]:text-[15px] [&_[data-slot=button].w-full]:font-semibold',
  '[&_.bg-card]:bg-surface',
);

/**
 * Sign in. `waiting` is the route's `loading.tsx`: the same screen, its form waiting, so a
 * press on Account draws the door at once (Next.js prefetches up to a `loading.tsx`).
 */
export function SignInScreen({
  returnPath = pathsConfig.app.home,
  waiting,
}: {
  returnPath?: string;
  waiting?: boolean;
}) {
  const t = useTranslations('askMu');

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
        {waiting ? (
          <SignInFormWaiting />
        ) : (
          <div className={KIT_FORM}>
            <SignInMethodsContainer
              paths={{ callback: pathsConfig.auth.callback, returnPath }}
              providers={authConfig.providers}
            />
          </div>
        )}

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

/** The form's fields and buttons, waiting: email and password when they are on, then Google. */
function SignInFormWaiting() {
  return (
    <Waiting className={'flex flex-col gap-3.5'}>
      {authConfig.providers.password ? (
        <>
          {[0, 1].map((field) => (
            <div className={'flex flex-col gap-1.5'} key={field}>
              <Skeleton className={'h-4 w-20'} />
              <Skeleton className={'h-12 w-full rounded-[8px]'} />
            </div>
          ))}
          <Skeleton className={'h-12 w-full rounded-[14px]'} />
          <Skeleton className={'mx-auto h-4 w-10'} />
        </>
      ) : null}
      <Skeleton className={'h-12 w-full rounded-[14px]'} />
    </Waiting>
  );
}
