import { notFound } from 'next/navigation';

import { getTranslations } from 'next-intl/server';

import { Badge } from '@kit/ui/badge';
import { Card, CardContent } from '@kit/ui/card';
import { PageBody } from '@kit/ui/page';
import { Trans } from '@kit/ui/trans';

import {
  canReview,
  loadAskMuProfile,
  loadPendingReviews,
} from '~/lib/server/ask-mu-profile';

import { HomeLayoutPageHeader } from '../_components/home-page-header';
import { ReviewButtons } from './_components/review-buttons';

export const generateMetadata = async () => {
  const t = await getTranslations('askMu.approvals');

  return { title: t('title') };
};

async function ApprovalsPage() {
  const profile = await loadAskMuProfile();

  if (!canReview(profile)) {
    notFound();
  }

  const pending = await loadPendingReviews();

  return (
    <PageBody>
      <HomeLayoutPageHeader
        title={<Trans i18nKey={'askMu.approvals.title'} />}
        description={<Trans i18nKey={'askMu.approvals.description'} />}
      />

      {pending.length === 0 ? (
        <p
          className={'text-muted-foreground text-sm'}
          data-test={'approvals-empty'}
        >
          <Trans i18nKey={'askMu.approvals.empty'} />
        </p>
      ) : (
        <div className={'flex max-w-2xl flex-col gap-3'}>
          {pending.map((person) => (
            <Card key={person.account_id} data-test={'approval-card'}>
              <CardContent
                className={
                  'flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between'
                }
              >
                <div className={'flex min-w-0 flex-col gap-1 text-sm'}>
                  <span className={'font-medium'}>{person.name}</span>

                  <span className={'text-muted-foreground break-all'}>
                    {person.email}
                  </span>

                  <span>
                    <Trans i18nKey={`askMu.roles.${person.role}`} />
                    {person.department ? (
                      <>
                        {' · '}
                        <Trans
                          i18nKey={`askMu.departments.${person.department}`}
                        />
                      </>
                    ) : null}
                    {person.batch ? (
                      <>
                        {' · '}
                        <Trans
                          i18nKey={'askMu.approvals.batch'}
                          values={{ batch: person.batch }}
                        />
                      </>
                    ) : null}
                  </span>

                  {person.student_id ? <span>{person.student_id}</span> : null}

                  {person.duplicate_student_id ? (
                    <Badge
                      className={'w-fit'}
                      variant={'destructive'}
                      data-test={'approval-duplicate'}
                    >
                      <Trans i18nKey={'askMu.approvals.duplicate'} />
                    </Badge>
                  ) : null}
                </div>

                <ReviewButtons accountId={person.account_id} />
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </PageBody>
  );
}

export default ApprovalsPage;
