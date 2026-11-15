'use client';

import { Suspense, use, useEffect, useState } from 'react';

import { Bell, MessageCircle, User } from 'lucide-react';
import { useTranslations } from 'next-intl';

import { Link, usePathname } from '@kit/i18n/navigation';
import { cn } from '@kit/ui/utils';

import { DoelMark } from '~/components/doel';
import pathsConfig from '~/config/paths.config';

import { LinkHint } from './link-hint';

// Chat first (owner, 2026-11-12): Admission, Services and the Directory open from chat
// answers, so they belong to Chat. Every role tool opens from Account.
const SECTIONS = [
  {
    key: 'chat',
    href: pathsConfig.app.chat,
    paths: [
      pathsConfig.app.chat,
      pathsConfig.app.admission,
      pathsConfig.app.services,
      pathsConfig.app.directory,
    ],
    Icon: MessageCircle,
  },
  {
    key: 'notices',
    href: pathsConfig.app.notices,
    paths: [pathsConfig.app.notices],
    Icon: Bell,
  },
  {
    key: 'account',
    href: pathsConfig.app.home,
    paths: [
      pathsConfig.app.home,
      pathsConfig.app.privacy,
      pathsConfig.auth.signIn,
    ],
    Icon: User,
  },
] as const;

const SEEN = 'askmu.noticesSeen';

/**
 * The dot on Notices: a notice newer than this device's last visit to the Notice Hub.
 * Kept in the browser, so it works for guests and needs no table. Blocked storage: no dot.
 */
function useNewNotices(newest: string | null, onNotices: boolean) {
  const [unseen, setUnseen] = useState(false);

  useEffect(() => {
    if (!newest) {
      return;
    }

    try {
      if (onNotices) {
        localStorage.setItem(SEEN, newest);
      }

      const seen = localStorage.getItem(SEEN);

      setUnseen(!seen || Date.parse(newest) > Date.parse(seen));
    } catch {
      setUnseen(false);
    }
  }, [newest, onNotices]);

  return unseen;
}

/** The dot, or its words for a screen reader, once the newest notice's date arrives. */
function NewNotices({
  newest,
  onNotices,
  part,
}: {
  newest: Promise<string | null>;
  onNotices: boolean;
  part: 'dot' | 'words';
}) {
  const t = useTranslations('askMu.nav');
  const unseen = useNewNotices(use(newest), onNotices);

  if (!unseen) {
    return null;
  }

  return part === 'dot' ? (
    <span
      className={
        'bg-stamp absolute top-[3px] left-[calc(50%+12px)] size-2 rounded-full md:top-0.5 md:left-[30px]'
      }
      data-test={'nav-new-notices'}
    />
  ) : (
    <span className={'sr-only'}>, {t('newNotices')}</span>
  );
}

function useCurrent() {
  const pathname = usePathname();

  return SECTIONS.find(({ paths }) =>
    paths.some((path) => pathname === path || pathname.startsWith(`${path}/`)),
  )?.key;
}

/** Three tabs at the foot of a phone; at md and up the same list becomes a left rail. */
export function AppNav({
  newestNotice,
}: {
  newestNotice: Promise<string | null>;
}) {
  const t = useTranslations('askMu.nav');
  const current = useCurrent();

  return (
    <nav
      aria-label={t('main')}
      className={cn(
        'bg-surface-raised border-line z-30',
        'fixed inset-x-0 bottom-0 grid grid-cols-3 border-t px-1 pt-1.5 pb-[calc(6px+env(safe-area-inset-bottom))]',
        'md:sticky md:top-0 md:flex md:h-dvh md:w-[232px] md:shrink-0 md:flex-col md:gap-1 md:border-t-0 md:border-r md:px-3 md:py-4',
      )}
    >
      <Link
        className={
          'hidden items-center gap-2.5 px-1.5 pt-1 pb-4 text-lg leading-6 font-bold md:flex'
        }
        href={pathsConfig.app.chat}
      >
        <span
          className={
            'bg-mascot-plate grid size-7 place-items-center overflow-hidden rounded-full'
          }
        >
          <DoelMark className={'size-[26px]'} />
        </span>
        Ask MU
      </Link>

      {SECTIONS.map(({ key, href, Icon }) => {
        const active = current === key;

        return (
          <Link
            aria-current={active ? 'page' : undefined}
            className={cn(
              'flex min-h-[52px] flex-col items-center justify-center gap-0.5 text-[11px] leading-[14px] font-semibold tracking-[0.02em] transition-transform duration-[120ms] active:scale-[.94]',
              'md:min-h-11 md:flex-row md:justify-start md:gap-2.5 md:px-1.5 md:text-sm md:leading-5 md:tracking-normal',
              active ? 'text-ink' : 'text-ink-muted',
            )}
            data-test={`nav-${key}`}
            href={href}
            key={key}
          >
            <span
              className={cn(
                'relative isolate grid h-[30px] w-14 place-items-center rounded-full transition-colors duration-200 ease-out md:h-8 md:w-10',
                active && 'bg-brand-soft text-brand',
              )}
            >
              <LinkHint
                className={'bg-brand-soft absolute inset-0 -z-10 rounded-full'}
              />

              <Icon aria-hidden className={'size-5'} strokeWidth={1.75} />

              {key === 'notices' ? (
                <Suspense>
                  <NewNotices
                    newest={newestNotice}
                    onNotices={active}
                    part={'dot'}
                  />
                </Suspense>
              ) : null}
            </span>

            {t(key)}

            {key === 'notices' ? (
              <Suspense>
                <NewNotices
                  newest={newestNotice}
                  onNotices={active}
                  part={'words'}
                />
              </Suspense>
            ) : null}
          </Link>
        );
      })}
    </nav>
  );
}
