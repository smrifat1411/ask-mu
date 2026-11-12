'use client';

import { useTransition } from 'react';

import { useLocale, useTranslations } from 'next-intl';

import { usePathname, useRouter } from '@kit/i18n/navigation';

const LANGUAGES = [
  { locale: 'en', label: 'EN', lang: 'en' },
  { locale: 'bn', label: 'বাং', lang: 'bn' },
];

/** EN and বাং as one segmented control. The chosen locale is kept in next-intl's cookie. */
export function LanguageSwitch() {
  const t = useTranslations('askMu.nav');
  const current = useLocale();
  const pathname = usePathname();
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  return (
    <div
      aria-label={t('language')}
      className={'bg-surface-sunken inline-flex rounded-full p-[3px]'}
      data-test={'language-switch'}
      role={'group'}
    >
      {LANGUAGES.map(({ locale, label, lang }) => (
        <button
          aria-pressed={current === locale}
          className={
            'text-ink-muted aria-pressed:bg-surface-raised aria-pressed:text-ink aria-pressed:shadow-elev-1 min-h-8 rounded-full px-3 text-[13px] leading-[18px] font-semibold'
          }
          disabled={pending}
          key={locale}
          lang={lang}
          onClick={() =>
            startTransition(() => router.replace(pathname, { locale }))
          }
          type={'button'}
        >
          {label}
        </button>
      ))}
    </div>
  );
}
