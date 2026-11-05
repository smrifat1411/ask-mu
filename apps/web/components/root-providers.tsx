'use client';

import type { AbstractIntlMessages } from 'next-intl';
import { ThemeProvider } from 'next-themes';

import { I18nClientProvider } from '@kit/i18n/provider';
import { CSPProvider } from '@kit/ui/csp-provider';

import { AuthProvider } from '~/components/auth-provider';
import appConfig from '~/config/app.config';

import { ReactQueryProvider } from './react-query-provider';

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
  theme = appConfig.theme,
  nonce,
  children,
}: RootProvidersProps) {
  return (
    <CSPProvider nonce={nonce}>
      <ReactQueryProvider>
        <I18nClientProvider locale={locale!} messages={messages}>
          <AuthProvider>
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
          </AuthProvider>
        </I18nClientProvider>
      </ReactQueryProvider>
    </CSPProvider>
  );
}
