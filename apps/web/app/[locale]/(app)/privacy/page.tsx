import { getTranslations } from 'next-intl/server';

import pathsConfig from '~/config/paths.config';

import { AppPage } from '../_components/app-page';

export const generateMetadata = async () => {
  const t = await getTranslations('askMu.privacy');

  return { title: t('title'), description: t('tagline') };
};

// NFR-PRV-01: what is collected and why, in plain words, before anyone signs in
const SECTIONS = [
  'collect',
  'why',
  'chat',
  'counting',
  'notCollected',
  'who',
  'delete',
] as const;

async function PrivacyPage() {
  const t = await getTranslations('askMu.privacy');

  return (
    <AppPage
      backHref={pathsConfig.app.home}
      description={t('tagline')}
      title={t('title')}
    >
      <div className={'flex flex-col gap-3.5'} data-test={'privacy'}>
        {SECTIONS.map((section) => (
          <section key={section}>
            <h2 className={'mb-1 text-base leading-6 font-semibold'}>
              {t(`${section}.title`)}
            </h2>

            <p className={'text-[15px] leading-6'}>{t(`${section}.body`)}</p>
          </section>
        ))}
      </div>
    </AppPage>
  );
}

export default PrivacyPage;
