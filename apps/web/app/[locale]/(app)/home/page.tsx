import { Suspense } from 'react';

import { redirect } from 'next/navigation';

import {
  ChartColumn,
  ChevronRight,
  Database,
  FileText,
  Hourglass,
  Inbox,
  List,
  Lock,
  LogOut,
  MessageCircleQuestion,
  Plus,
  Settings,
  ShieldCheck,
  SquarePen,
  TriangleAlert,
  Users,
} from 'lucide-react';
import { getFormatter, getTranslations } from 'next-intl/server';

import { Link } from '@kit/i18n/navigation';
import { getSupabaseServerClient } from '@kit/supabase/server-client';

import pathsConfig from '~/config/paths.config';
import {
  canPostNotice,
  canReview,
  canReviewContent,
  canVerifyNotices,
  countContentToReview,
  isAdmin,
  loadAutoApprove,
  loadAskMuProfile,
  loadPendingReviews,
  loadUnverifiedNotices,
} from '~/lib/server/ask-mu-profile';

import { AppPage } from '../_components/app-page';
import { LinkHint } from '../_components/link-hint';
import {
  BADGE_PENDING,
  BUTTON_PRIMARY,
  Banner,
  CARD,
  EYEBROW,
  Facts,
  ICON,
  INITIALS,
  initialsOf,
  LIST,
  ROW_LINK,
  ROW_SUB,
  ROW_TITLE,
  WarnBanner,
} from '../_components/ui';
import { RoleBadge, StatusBadge } from './_components/badges';
import { SignOutButton } from './_components/sign-out-button';

type Profile = Awaited<ReturnType<typeof loadAskMuProfile>>;

export const generateMetadata = async () => {
  const t = await getTranslations('askMu.nav');

  return { title: t('account') };
};

/** What waits for this person: the numbers beside their tools */
async function loadCounts(profile: Profile) {
  const client = getSupabaseServerClient();
  const count = async (query: PromiseLike<{ count: number | null }>) =>
    (await query).count ?? 0;

  const [approvals, review, notices, unanswered, reports] = await Promise.all([
    canReview(profile) ? loadPendingReviews().then((rows) => rows.length) : 0,
    canReviewContent(profile)
      ? countContentToReview(
          profile.role === 'staff' ? (profile.office ?? '') : null,
        )
      : 0,
    // Shown only when Review is about notices alone
    canVerifyNotices(profile) && !canReviewContent(profile)
      ? loadUnverifiedNotices().then((rows) => rows.length)
      : 0,
    isAdmin(profile)
      ? count(
          client
            .from('chat_unanswered')
            .select('id', { count: 'exact', head: true })
            .eq('status', 'open'),
        )
      : 0,
    isAdmin(profile)
      ? count(
          client
            .from('chat_reports')
            .select('id', { count: 'exact', head: true })
            .eq('status', 'open'),
        )
      : 0,
  ]);

  return { approvals, review, notices, questions: unanswered + reports };
}

async function loadAccount(id: string) {
  const { data } = await getSupabaseServerClient()
    .from('accounts')
    .select('name, email')
    .eq('id', id)
    .single();

  return data;
}

async function UserHomePage() {
  const profile = await loadAskMuProfile();

  if (!profile.onboarded_at) {
    redirect(pathsConfig.app.onboarding);
  }

  // Not awaited: the screen paints, and each tool's number streams in beside it. A failed
  // count shows no number rather than taking the screen down.
  const counts = loadCounts(profile).catch((error: unknown) => {
    console.error('Could not count the waiting work', error);

    return null;
  });

  const [account, t, auto] = await Promise.all([
    loadAccount(profile.account_id),
    getTranslations('askMu'),
    isAdmin(profile) ? loadAutoApprove() : null,
  ]);

  const name = account?.name || account?.email || '';
  const department = profile.department?.toUpperCase();

  const facts = profile.student_id
    ? [
        { label: t('profile.studentId'), value: profile.student_id },
        { label: t('profile.dept'), value: department ?? '—' },
        { label: t('profile.batch'), value: profile.batch ?? '—' },
      ]
    : [
        profile.role === 'staff'
          ? { label: t('admin.office'), value: profile.office ?? '—' }
          : { label: t('profile.department'), value: department ?? '—' },
        { label: t('profile.email'), value: account?.email ?? '—' },
      ];

  const tools: ToolProps[] = [];

  if (canReview(profile)) {
    tools.push({
      href: pathsConfig.app.approvals,
      Icon: Inbox,
      label: t('approvals.title'),
      count: counts.then((all) => all?.approvals),
      test: 'approvals-link',
    });
  }

  if (canReviewContent(profile)) {
    tools.push({
      href: pathsConfig.app.review,
      Icon: SquarePen,
      label: t('review.title'),
      count: counts.then((all) => all?.review),
      test: 'review-link',
    });
  } else if (canVerifyNotices(profile)) {
    tools.push({
      href: pathsConfig.app.review,
      Icon: ShieldCheck,
      label: t('review.verifyTitle'),
      count: counts.then((all) => all?.notices),
      test: 'review-link',
    });
  }

  if (canPostNotice(profile)) {
    tools.push({
      href: pathsConfig.app.addNotice,
      Icon: Plus,
      label: t('notices.add'),
      test: 'add-notice-link',
    });
  }

  if (isAdmin(profile)) {
    tools.push(
      {
        href: pathsConfig.app.adminAnalytics,
        Icon: ChartColumn,
        label: t('analytics.title'),
        note: t('analytics.toolNote'),
        test: 'admin-analytics-link',
      },
      {
        href: pathsConfig.app.adminUsers,
        Icon: Users,
        label: t('admin.users'),
        test: 'admin-users-link',
      },
      {
        href: pathsConfig.app.adminSources,
        Icon: Database,
        label: t('admin.sources'),
        test: 'admin-sources-link',
      },
      {
        href: pathsConfig.app.adminQuestions,
        Icon: MessageCircleQuestion,
        label: t('admin.questions'),
        count: counts.then((all) => all?.questions),
        test: 'admin-questions-link',
      },
      {
        href: pathsConfig.app.adminAudit,
        Icon: List,
        label: t('admin.audit'),
        test: 'admin-audit-link',
      },
      {
        href: pathsConfig.app.adminKnowledge,
        Icon: FileText,
        label: t('admin.knowledge'),
        note: t('addKnowledge.toolNote'),
        test: 'admin-knowledge-link',
      },
      {
        href: pathsConfig.app.adminAppSettings,
        Icon: ShieldCheck,
        label: t('admin.appSettings'),
        note: auto?.is_on ? t('review.states.auto') : undefined,
        test: 'admin-app-settings-link',
      },
    );
  }

  return (
    <AppPage title={t('nav.account')}>
      <section
        className={`${CARD} flex flex-col gap-3 p-4`}
        data-test={`account-status-${profile.status}`}
      >
        <div className={'flex min-w-0 items-center gap-3'}>
          <span aria-hidden className={INITIALS}>
            {initialsOf(name)}
          </span>

          <div className={'min-w-0 flex-1'}>
            <h2 className={'text-base leading-6 font-semibold wrap-anywhere'}>
              {name}
            </h2>

            <div className={'mt-1 flex flex-wrap gap-1.5'}>
              <RoleBadge role={profile.role} />
              <StatusBadge status={profile.status} />
            </div>
          </div>
        </div>

        <Facts items={facts} wide={!profile.student_id} />
      </section>

      {profile.status === 'pending' ? (
        <Banner icon={<Hourglass {...ICON} />} tone={'info'}>
          <b>{t('status.pending.title')}.</b>{' '}
          {t(
            profile.role === 'student'
              ? 'status.pending.student'
              : 'status.pending.other',
          )}{' '}
          {t('status.pending.wrongDetails')}
        </Banner>
      ) : null}

      {profile.status === 'rejected' ? (
        <div className={`${CARD} flex flex-col gap-3 p-4`}>
          <WarnBanner>
            <b>{t('status.rejected.title')}.</b>{' '}
            {t('status.rejected.description')}
          </WarnBanner>

          <Link
            className={BUTTON_PRIMARY}
            data-test={'account-status-resubmit'}
            href={pathsConfig.app.onboarding}
          >
            {t('status.rejected.resubmit')}
          </Link>
        </div>
      ) : null}

      {profile.status === 'suspended' ? (
        <Banner icon={<TriangleAlert {...ICON} />} tone={'warn'}>
          <b>{t('status.suspended.title')}.</b>{' '}
          {t('status.suspended.description')}
        </Banner>
      ) : null}

      {tools.length ? (
        <>
          <h2 className={`${EYEBROW} mt-1`}>{t('account.yourTools')}</h2>

          <ul className={LIST}>
            {tools.map((tool) => (
              <Tool key={tool.href} {...tool} />
            ))}
          </ul>
        </>
      ) : null}

      <h2 className={`${EYEBROW} mt-1`}>{t('account.more')}</h2>

      <ul className={LIST}>
        <Tool
          href={pathsConfig.app.personalAccountSettings}
          Icon={Settings}
          label={t('account.settings')}
          test={'settings-link'}
        />

        <Tool
          href={pathsConfig.app.privacy}
          Icon={Lock}
          label={t('account.privacy')}
        />

        <li className={'border-line border-t'}>
          <SignOutButton className={`${ROW_LINK} w-full text-left`}>
            <span aria-hidden className={INITIALS}>
              <LogOut {...ICON} className={'size-5'} />
            </span>

            <span className={ROW_TITLE}>{t('account.signOut')}</span>
          </SignOutButton>
        </li>
      </ul>
    </AppPage>
  );
}

type ToolProps = {
  href: string;
  Icon: React.ComponentType<React.SVGProps<SVGSVGElement>>;
  label: string;
  count?: Promise<number | undefined>;
  // A short line under the label, such as a rule that is on
  note?: string;
  test?: string;
};

function Tool({ href, Icon, label, count, note, test }: ToolProps) {
  return (
    <li className={'border-line border-t first:border-t-0'}>
      <Link className={ROW_LINK} data-test={test} href={href}>
        <span aria-hidden className={INITIALS}>
          <Icon {...ICON} className={'size-5'} />
        </span>

        <span className={'flex min-w-0 flex-1 flex-col'}>
          <span className={ROW_TITLE}>{label}</span>
          {note ? <span className={ROW_SUB}>{note}</span> : null}
        </span>

        {count ? (
          <Suspense>
            <CountBadge count={count} />
          </Suspense>
        ) : null}

        <LinkHint className={'bg-ink-muted size-2 shrink-0 rounded-full'} />

        <ChevronRight {...ICON} className={'text-ink-muted size-4'} />
      </Link>
    </li>
  );
}

async function CountBadge({ count }: { count: Promise<number | undefined> }) {
  const [value, format] = await Promise.all([count, getFormatter()]);

  return value ? (
    <span className={BADGE_PENDING}>{format.number(value)}</span>
  ) : null;
}

export default UserHomePage;
