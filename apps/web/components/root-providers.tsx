'use client';

import type { AbstractIntlMessages } from 'next-intl';
import { ThemeProvider } from 'next-themes';

import { I18nClientProvider } from '@kit/i18n/provider';
import { CSPProvider } from '@kit/ui/csp-provider';

type RootProvidersProps = React.PropsWithChildren<{
  // The language to use for the app (optional)
  locale?: string;
  // The theme (light or dark or system) (optional)
  theme?: string;
  // The CSP nonce to pass to scripts (optional)
  nonce?: string;
  messages: AbstractIntlMessages;
}>;

export function RootProviders({
  locale = 'en',
  messages,
  // The server layout passes the cookie's theme; only global-error falls back to this
  theme = process.env.NEXT_PUBLIC_DEFAULT_THEME_MODE ?? 'light',
  nonce,
  children,
}: RootProvidersProps) {
  return (
    <CSPProvider nonce={nonce}>
      <I18nClientProvider locale={locale!} messages={messages}>
        <ThemeProvider
          attribute="class"
          enableSystem
          disableTransitionOnChange
          defaultTheme={theme}
          enableColorScheme={false}
          nonce={nonce}
        >
          {children}
        </ThemeProvider>
      </I18nClientProvider>
    </CSPProvider>
  );
}
