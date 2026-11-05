import { notFound } from 'next/navigation';

import { getTranslations } from 'next-intl/server';

import { Trans } from '@kit/ui/trans';

import { canPostNotice, loadAskMuProfile } from '~/lib/server/ask-mu-profile';

import { AppPage } from '../../../_components/app-page';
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

  return (
    <AppPage
      description={
        <Trans
          i18nKey={
            profile.role === 'class_rep'
              ? 'askMu.noticeForm.descriptionForward'
              : 'askMu.noticeForm.descriptionOfficial'
          }
        />
      }
      title={<Trans i18nKey={'askMu.notices.add'} />}
    >
      <NoticeForm
        forwardOnly={profile.role === 'class_rep'}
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
