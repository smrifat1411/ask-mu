import { Suspense } from 'react';

import Form from 'next/form';
import { notFound } from 'next/navigation';

import { getLocale, getTranslations } from 'next-intl/server';

import { Link, getPathname } from '@kit/i18n/navigation';
import { getSupabaseServerClient } from '@kit/supabase/server-client';

import authConfig from '~/config/auth.config';
import pathsConfig from '~/config/paths.config';
import { isAdmin, loadAskMuProfile } from '~/lib/server/ask-mu-profile';

import { AppPage } from '../../../_components/app-page';
import {
  EmptyState,
  INITIALS,
  LINK,
  LIST,
  ROW,
  ROW_SUB,
  ROW_TITLE,
  RowsSkeleton,
  SearchField,
  Waiting,
  initialsOf,
} from '../../../_components/ui';
import { StatusBadge } from '../../_components/badges';
import { AddUser, UserRow } from '../_components/admin-forms';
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
  const [t, locale] = await Promise.all([
    getTranslations('askMu'),
    getLocale(),
  ]);

  // The add button and the search never wait; the people wait in their own <Suspense>,
  // keyed by the search and the page, so a new search shows its rows waiting
  return (
    <AppPage
      backHref={pathsConfig.app.home}
      description={t('admin.usersDescription')}
      title={t('admin.users')}
    >
      {/* Accounts come from the admin only while sign-in is email and password */}
      {authConfig.providers.password ? <AddUser /> : null}

      <Form
        action={getPathname({ href: PATH, locale })}
        key={q}
        role={'search'}
      >
        <SearchField
          data-test={'users-search'}
          defaultValue={q}
          label={t('admin.searchUsers')}
          name={'q'}
        />
      </Form>

      <Suspense
        fallback={
          <Waiting>
            <RowsSkeleton lead rows={6} />
          </Waiting>
        }
        key={`${q ?? ''}|${page}`}
      >
        <People page={page} q={q} selfId={profile.account_id} />
      </Suspense>
    </AppPage>
  );
}

async function People({
  q,
  page,
  selfId,
}: {
  q: string | undefined;
  page: number;
  selfId: string;
}) {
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
    <>
      {shown.length === 0 ? (
        <EmptyState data-test={'users-empty'} title={t('admin.noUsers')} />
      ) : (
        <ul className={LIST}>
          {shown.map((user) => {
            const self = user.account_id === selfId;

            // What tells two people apart: department and batch, ID, office
            const detail = self
              ? t('admin.yourself')
              : [
                  user.department?.toUpperCase(),
                  user.batch,
                  user.student_id,
                  user.role === 'staff'
                    ? t('admin.officeIs', {
                        office: user.office ?? t('admin.noOffice'),
                      })
                    : null,
                ]
                  .filter(Boolean)
                  .join(' · ');

            // No email, as in the prototype: search finds people by it
            const sub = [t(`roles.${user.role}`), detail]
              .filter(Boolean)
              .join(' · ');

            const initials = initialsOf(user.name || user.email);
            const badge = <StatusBadge status={user.status} />;

            return (
              <li
                className={'border-line border-t first:border-t-0'}
                data-test={'user-row'}
                key={user.account_id}
              >
                {self ? (
                  <div className={ROW}>
                    <span aria-hidden className={INITIALS}>
                      {initials}
                    </span>

                    <div className={'min-w-0 flex-1'}>
                      <p className={ROW_TITLE}>{user.name}</p>
                      <p className={ROW_SUB}>{sub}</p>
                    </div>

                    {badge}
                  </div>
                ) : (
                  <UserRow
                    badge={badge}
                    initials={initials}
                    key={`${user.role}-${user.status}-${user.office}`}
                    offices={offices.data}
                    passwords={authConfig.providers.password}
                    sub={sub}
                    user={user}
                  />
                )}
              </li>
            );
          })}
        </ul>
      )}

      {page > 1 || users.data.length > PAGE_SIZE ? (
        <nav
          aria-label={t('notices.pagination')}
          className={'flex justify-between'}
        >
          {page > 1 ? (
            <Link className={LINK} href={pageHref(q, page - 1)}>
              {t('directory.previous')}
            </Link>
          ) : (
            <span />
          )}

          {users.data.length > PAGE_SIZE ? (
            <Link className={LINK} href={pageHref(q, page + 1)}>
              {t('directory.next')}
            </Link>
          ) : (
            <span />
          )}
        </nav>
      ) : null}
    </>
  );
}

export default UsersPage;
