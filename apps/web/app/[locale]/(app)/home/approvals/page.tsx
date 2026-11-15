import { Suspense } from 'react';

import { notFound } from 'next/navigation';

import { Users } from 'lucide-react';
import { getFormatter, getTranslations } from 'next-intl/server';

import pathsConfig from '~/config/paths.config';
import {
  canReview,
  loadAskMuProfile,
  loadPendingReviews,
} from '~/lib/server/ask-mu-profile';

import { AppPage } from '../../_components/app-page';
import {
  Banner,
  CardSkeleton,
  EmptyState,
  HINT,
  ICON,
  TAGLINE,
  Waiting,
  initialsOf,
} from '../../_components/ui';
import { ApprovalCard, Person } from './_components/approval-card';

export const generateMetadata = async () => {
  const t = await getTranslations('askMu.approvals');

  return { title: t('title') };
};

// The role check runs before anything streams, so a 404 stays a 404 (no loading.tsx here);
// the heading paints, and the people wait in their own <Suspense>.
async function ApprovalsPage() {
  const profile = await loadAskMuProfile();

  if (!canReview(profile)) {
    notFound();
  }

  const t = await getTranslations('askMu.approvals');

  return (
    <AppPage backHref={pathsConfig.app.home} title={t('title')}>
      <Suspense
        fallback={
          <Waiting className={'flex flex-col gap-3.5'}>
            <CardSkeleton lines={2} />
            <CardSkeleton lines={2} />
          </Waiting>
        }
      >
        <Pending profile={profile} />
      </Suspense>
    </AppPage>
  );
}

async function Pending({
  profile,
}: {
  profile: Awaited<ReturnType<typeof loadAskMuProfile>>;
}) {
  const [pending, t, format] = await Promise.all([
    loadPendingReviews(),
    getTranslations('askMu'),
    getFormatter(),
  ]);

  const department = profile.department?.toUpperCase() ?? '';
  const now = new Date();

  // Who this person approves, as the database decides it in ask_mu_can_review
  const scope =
    profile.role === 'class_rep'
      ? t('approvals.scopeRep', {
          department,
          batch: Number(profile.batch ?? 0),
        })
      : profile.role === 'teacher'
        ? t('approvals.scopeTeacher', { department })
        : t('approvals.scopeAdmin');

  const people: Person[] = pending.map((person) => ({
    account_id: person.account_id,
    name: person.name,
    email: person.email,
    initials: initialsOf(person.name || person.email),
    ago: format.relativeTime(new Date(person.onboarded_at), now),
    duplicate: person.duplicate_student_id,
    facts: person.student_id
      ? [
          { label: t('profile.studentId'), value: person.student_id },
          {
            label: t('profile.dept'),
            value: person.department?.toUpperCase() ?? '—',
          },
          {
            label: t('profile.batch'),
            value: person.batch ? format.number(Number(person.batch)) : '—',
          },
        ]
      : [
          { label: t('profile.role'), value: t(`roles.${person.role}`) },
          {
            label: t('profile.department'),
            value: person.department?.toUpperCase() ?? '—',
          },
        ],
  }));

  return (
    <>
      {people.length ? (
        <p className={TAGLINE}>{t('approvals.description')}</p>
      ) : null}

      {people.length === 0 ? (
        <EmptyState
          data-test={'approvals-empty'}
          text={t('approvals.emptyText')}
          title={t('approvals.empty')}
        />
      ) : (
        <>
          <Banner icon={<Users {...ICON} />} tone={'info'}>
            {scope}
          </Banner>

          <p className={HINT}>
            {t('approvals.waiting', { count: people.length })}
          </p>

          {people.map((person) => (
            <ApprovalCard key={person.account_id} person={person} />
          ))}
        </>
      )}
    </>
  );
}

export default ApprovalsPage;
