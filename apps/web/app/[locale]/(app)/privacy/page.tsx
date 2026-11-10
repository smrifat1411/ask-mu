import { getTranslations } from 'next-intl/server';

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
  'notCollected',
  'who',
  'delete',
] as const;

async function PrivacyPage() {
  const t = await getTranslations('askMu.privacy');

  return (
    <AppPage description={t('tagline')} title={t('title')}>
      <div className={'flex flex-col gap-6'} data-test={'privacy'}>
        {SECTIONS.map((section) => (
          <section className={'flex flex-col gap-2'} key={section}>
            <h2 className={'text-xl font-semibold'}>{t(`${section}.title`)}</h2>
            <p className={'leading-relaxed'}>{t(`${section}.body`)}</p>
          </section>
        ))}
      </div>
    </AppPage>
  );
}

export default PrivacyPage;
