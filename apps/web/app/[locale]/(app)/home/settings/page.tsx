import { use } from 'react';

import { Eye, Globe } from 'lucide-react';
import { getTranslations } from 'next-intl/server';

import { PersonalAccountSettingsContainer } from '@kit/accounts/personal-account-settings';
import { getSupabaseServerClient } from '@kit/supabase/server-client';

import authConfig from '~/config/auth.config';
import { getRootTheme } from '~/lib/root-theme';
import { requireUserInServerComponent } from '~/lib/server/require-user-in-server-component';

import { LanguageSwitch } from '../../_components/language-switch';
import { ICON, INITIALS, LIST, ROW, ROW_TITLE } from '../../_components/ui';
import { PasswordForm } from './_components/password-form';
import { ThemeSwitch } from './_components/theme-switch';

export const generateMetadata = async () => {
  const t = await getTranslations('askMu.account');

  return { title: t('settings') };
};

function PersonalAccountSettingsPage() {
  const user = use(requireUserInServerComponent());
  const t = use(getTranslations('askMu.settings'));
  const theme = use(getRootTheme());
  const claims = use(getSupabaseServerClient().auth.getClaims()).data?.claims;

  // Only a password account has a password to change; Google-only has none
  const hasPassword =
    authConfig.providers.password &&
    Boolean(claims?.app_metadata?.providers?.includes('email'));

  return (
    <>
      <ul className={LIST}>
        <li className={ROW}>
          <span aria-hidden className={INITIALS}>
            <Globe {...ICON} className={'size-5'} />
          </span>

          <span className={`${ROW_TITLE} flex-1`}>{t('language')}</span>

          <LanguageSwitch />
        </li>

        <li className={ROW}>
          <span aria-hidden className={INITIALS}>
            <Eye {...ICON} className={'size-5'} />
          </span>

          <span className={`${ROW_TITLE} flex-1`}>{t('theme')}</span>

          <ThemeSwitch initial={theme} />
        </li>
      </ul>

      <PersonalAccountSettingsContainer userId={user.id}>
        {hasPassword ? <PasswordForm /> : null}
      </PersonalAccountSettingsContainer>
    </>
  );
}

export default PersonalAccountSettingsPage;
