import Form from 'next/form';
import Link from 'next/link';
import { notFound } from 'next/navigation';

import { Search } from 'lucide-react';
import { getTranslations } from 'next-intl/server';

import { getSupabaseServerClient } from '@kit/supabase/server-client';
import { Badge } from '@kit/ui/badge';
import { Button } from '@kit/ui/button';
import { Input } from '@kit/ui/input';

import pathsConfig from '~/config/paths.config';
import { isAdmin, loadAskMuProfile } from '~/lib/server/ask-mu-profile';

import { AppPage } from '../../../_components/app-page';
import { UserForm } from '../_components/admin-forms';
import { AdminParamsSchema } from '../_lib/admin.schema';

const PATH = pathsConfig.app.adminUsers;
const PAGE_SIZE = 50;

export const generateMetadata = async () => {
  const t = await getTranslations('askMu.admin');

  return { title: t('users') };
};

function pageHref(q: string | undefined, page: number) {
  const query = new URLSearchParams();

  if (q) {
    query.set('q', q);
  }

  if (page > 1) {
    query.set('page', String(page));
  }

  return query.size ? `${PATH}?${query}` : PATH;
}

async function UsersPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const profile = await loadAskMuProfile();

  if (!isAdmin(profile)) {
    notFound();
  }

  const { q, page } = AdminParamsSchema.parse(await searchParams);
  const client = getSupabaseServerClient();
  const t = await getTranslations('askMu');

  // One more than a page, to know whether a next page exists
  const [users, offices] = await Promise.all([
    client.rpc('ask_mu_admin_users', {
      p_query: q,
      p_offset: (page - 1) * PAGE_SIZE,
      p_limit: PAGE_SIZE + 1,
    }),
    client.rpc('ask_mu_content_offices'),
  ]);

  if (users.error || offices.error) {
    throw users.error ?? offices.error;
  }

  const shown = users.data.slice(0, PAGE_SIZE);

  return (
    <AppPage description={t('admin.usersDescription')} title={t('admin.users')}>
      <Form action={PATH} className={'relative'} key={q} role={'search'}>
        <Input
          aria-label={t('admin.searchUsers')}
          className={
            'bg-card dark:bg-card h-11 rounded-xl pr-11 pl-3.5 text-base'
          }
          data-test={'users-search'}
          defaultValue={q}
          maxLength={200}
          name={'q'}
          placeholder={t('admin.searchUsers')}
          type={'search'}
        />

        <Button
          aria-label={t('notices.search')}
          className={'absolute top-1.5 right-1.5'}
          size={'icon'}
          type={'submit'}
          variant={'ghost'}
        >
          <Search aria-hidden className={'size-4'} />
        </Button>
      </Form>

      {shown.length === 0 ? (
        <p
          className={'text-muted-foreground text-sm'}
          data-test={'users-empty'}
        >
          {t('admin.noUsers')}
        </p>
      ) : (
        <ul className={'flex flex-col gap-3'}>
          {shown.map((user) => (
            <li
              className={'bg-card flex flex-col gap-3 rounded-2xl border p-4'}
              data-test={'user-row'}
              key={user.account_id}
            >
              <div className={'flex min-w-0 flex-col gap-1 text-sm'}>
                <span className={'flex flex-wrap items-center gap-2'}>
                  <span className={'font-medium'}>{user.name}</span>
                  <Badge
                    variant={
                      user.status === 'suspended' ? 'destructive' : 'outline'
                    }
                  >
                    {t(`admin.statuses.${user.status}`)}
                  </Badge>
                </span>

                <span className={'text-muted-foreground break-all'}>
                  {user.email}
                </span>

                <span>
                  {[
                    t(`roles.${user.role}`),
                    user.department
                      ? t(`departments.${user.department}`)
                      : null,
                    user.batch
                      ? t('approvals.batch', { batch: user.batch })
                      : null,
                    user.student_id,
                    user.office,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </span>
              </div>

              {user.account_id === profile.account_id ? (
                <p className={'text-muted-foreground text-sm'}>
                  {t('admin.yourself')}
                </p>
              ) : (
                <UserForm
                  key={`${user.role}-${user.status}-${user.office}`}
                  offices={offices.data}
                  user={user}
                />
              )}
            </li>
          ))}
        </ul>
      )}

      {page > 1 || users.data.length > PAGE_SIZE ? (
        <nav
          aria-label={t('notices.pagination')}
          className={'flex justify-between text-sm'}
        >
          {page > 1 ? (
            <Link
              className={
                'inline-flex min-h-11 items-center font-medium hover:underline'
              }
              href={pageHref(q, page - 1)}
            >
              {t('directory.previous')}
            </Link>
          ) : (
            <span />
          )}

          {users.data.length > PAGE_SIZE ? (
            <Link
              className={
                'inline-flex min-h-11 items-center font-medium hover:underline'
              }
              href={pageHref(q, page + 1)}
            >
              {t('directory.next')}
            </Link>
          ) : (
            <span />
          )}
        </nav>
      ) : null}
    </AppPage>
  );
}

export default UsersPage;
