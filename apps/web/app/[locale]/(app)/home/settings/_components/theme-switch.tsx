'use client';

import { useTranslations } from 'next-intl';
import { useTheme } from 'next-themes';

const THEMES = ['light', 'dark'] as const;

/** Light and Dark as one segmented control; the cookie lets the server paint the right one. */
export function ThemeSwitch({ initial }: { initial: string }) {
  const t = useTranslations('askMu.settings');
  const { resolvedTheme, setTheme } = useTheme();
  // The server knows the cookie, not the browser's storage: start from it so both agree
  const current = resolvedTheme ?? initial;

  return (
    <div
      aria-label={t('theme')}
      className={'bg-surface-sunken inline-flex rounded-full p-[3px]'}
      data-test={'theme-switch'}
      role={'group'}
    >
      {THEMES.map((theme) => (
        <button
          aria-pressed={current === theme}
          className={
            'text-ink-muted aria-pressed:bg-surface-raised aria-pressed:text-ink aria-pressed:shadow-elev-1 min-h-8 rounded-full px-3 text-[13px] leading-[18px] font-semibold'
          }
          key={theme}
          onClick={() => {
            setTheme(theme);
            document.cookie = `theme=${theme}; path=/; max-age=31536000`;
          }}
          type={'button'}
        >
          {t(theme)}
        </button>
      ))}
    </div>
  );
}
