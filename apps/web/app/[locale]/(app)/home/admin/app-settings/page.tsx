import { notFound } from 'next/navigation';

import { Hourglass, List, TriangleAlert } from 'lucide-react';
import { getFormatter, getTranslations } from 'next-intl/server';

import { Link } from '@kit/i18n/navigation';

import pathsConfig from '~/config/paths.config';
import {
  isAdmin,
  loadAskMuProfile,
  loadAutoApprove,
} from '~/lib/server/ask-mu-profile';

import { AppPage } from '../../../_components/app-page';
import { Banner, CARD, EYEBROW, ICON, LINK } from '../../../_components/ui';
import {
  AutoApproveSwitch,
  KEEPS,
  KeepsList,
} from '../_components/auto-approve-switch';

export const generateMetadata = async () => {
  const t = await getTranslations('askMu.appSettings');

  return { title: t('title') };
};

// App-wide rules, apart from personal Settings (language, theme, password)
async function AppSettingsPage() {
  const profile = await loadAskMuProfile();

  if (!isAdmin(profile)) {
    notFound();
  }

  const [t, format, auto] = await Promise.all([
    getTranslations('askMu'),
    getFormatter(),
    loadAutoApprove(),
  ]);

  const facts = auto.is_on
    ? [
        [t('appSettings.by'), auto.by_name ?? '—'],
        [
          t('appSettings.since'),
          auto.since
            ? format.dateTime(new Date(auto.since), {
                dateStyle: 'medium',
                timeStyle: 'short',
              })
            : '—',
        ],
        [t('appSettings.count'), format.number(auto.approved_count)],
      ]
    : [];

  return (
    <AppPage
      backHref={pathsConfig.app.home}
      description={t('appSettings.description')}
      title={t('appSettings.title')}
    >
      <h2 className={EYEBROW}>{t('appSettings.answers')}</h2>

      <section
        className={`${CARD} flex flex-col gap-3 p-4`}
        data-state={auto.is_on ? 'on' : 'off'}
        data-test={'auto-approve'}
      >
        <AutoApproveSwitch on={auto.is_on} />

        <Banner
          icon={
            auto.is_on ? <TriangleAlert {...ICON} /> : <Hourglass {...ICON} />
          }
          tone={auto.is_on ? 'warn' : 'info'}
        >
          {t(auto.is_on ? 'appSettings.onNote' : 'appSettings.offNote')}
        </Banner>

        {auto.is_on ? (
          <>
            <dl
              className={
                'm-0 grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1.5 text-sm leading-[22px]'
              }
            >
              {facts.map(([label, value]) => (
                <div className={'contents'} key={label}>
                  <dt className={'text-ink-muted'}>{label}</dt>
                  <dd
                    className={
                      'm-0 text-right font-semibold wrap-anywhere tabular-nums'
                    }
                  >
                    {value}
                  </dd>
                </div>
              ))}
            </dl>

            <Link className={LINK} href={pathsConfig.app.adminAudit}>
              <List {...ICON} className={'size-4'} />
              {t('appSettings.seeAudit')}
            </Link>
          </>
        ) : null}
      </section>

      <h2 className={EYEBROW}>{t('appSettings.keepsTitle')}</h2>

      <KeepsList keys={KEEPS} />
    </AppPage>
  );
}

export default AppSettingsPage;
