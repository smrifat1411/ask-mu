import { notFound } from 'next/navigation';

import { getTranslations } from 'next-intl/server';

import pathsConfig from '~/config/paths.config';
import { canPostNotice, loadAskMuProfile } from '~/lib/server/ask-mu-profile';

import { AppPage } from '../../../_components/app-page';
import { Seal } from '../../../_components/seal';
import { Banner, WarnBanner } from '../../../_components/ui';
import { NoticeForm } from './_components/notice-form';

export const generateMetadata = async () => {
  const t = await getTranslations('askMu.notices');

  return { title: t('add') };
};

async function AddNoticePage() {
  const profile = await loadAskMuProfile();

  if (!canPostNotice(profile)) {
    notFound();
  }

  // en-CA formats as YYYY-MM-DD, which is what a date input expects
  const today = new Date().toLocaleDateString('en-CA', {
    timeZone: 'Asia/Dhaka',
  });

  const t = await getTranslations('askMu');
  const forwardOnly = profile.role === 'class_rep';

  return (
    <AppPage backHref={pathsConfig.app.home} title={t('notices.add')}>
      {forwardOnly ? (
        <WarnBanner>{t('noticeForm.descriptionForward')}</WarnBanner>
      ) : (
        <Banner icon={<Seal />} tone={'success'}>
          {t('noticeForm.descriptionOfficial')}
        </Banner>
      )}

      <NoticeForm
        forwardOnly={forwardOnly}
        lockedDepartment={
          profile.role === 'teacher'
            ? (profile.department ?? undefined)
            : undefined
        }
        today={today}
        userId={profile.account_id}
      />
    </AppPage>
  );
}

export default AddNoticePage;
