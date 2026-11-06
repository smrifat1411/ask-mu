'use client';

import Link from 'next/link';

import {
  BookUser,
  ClipboardList,
  GraduationCap,
  Megaphone,
  MessageCircle,
  UserRound,
} from 'lucide-react';
import { useTranslations } from 'next-intl';

import { usePathname } from '@kit/i18n/navigation';
import { Trans } from '@kit/ui/trans';
import { cn } from '@kit/ui/utils';

import pathsConfig from '~/config/paths.config';

// A new section added here appears in both bars
const SECTIONS = [
  {
    path: pathsConfig.app.chat,
    label: 'askMu.nav.chat',
    Icon: MessageCircle,
  },
  {
    path: pathsConfig.app.notices,
    label: 'askMu.nav.notices',
    Icon: Megaphone,
  },
  {
    path: pathsConfig.app.admission,
    label: 'askMu.nav.admission',
    Icon: GraduationCap,
  },
  {
    path: pathsConfig.app.services,
    label: 'askMu.nav.services',
    Icon: ClipboardList,
  },
  {
    path: pathsConfig.app.directory,
    label: 'askMu.nav.directory',
    Icon: BookUser,
  },
];

const ACCOUNT = {
  path: pathsConfig.app.home,
  label: 'askMu.nav.account',
  Icon: UserRound,
};

function useIsActive() {
  const pathname = usePathname();

  return (path: string) => pathname === path || pathname.startsWith(`${path}/`);
}

export function TopNav() {
  const isActive = useIsActive();
  const t = useTranslations('askMu.nav');

  return (
    <nav aria-label={t('main')} className={'hidden md:block'}>
      <ul className={'flex items-center gap-6'}>
        {SECTIONS.map(({ path, label }) => (
          <li key={path}>
            <Link
              aria-current={isActive(path) ? 'page' : undefined}
              className={cn(
                'hover:text-brand-foreground text-sm font-medium transition-colors',
                isActive(path) ? 'text-brand-foreground' : 'text-brand-muted',
              )}
              href={path}
            >
              <Trans i18nKey={label} />
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}

export function BottomNav() {
  const isActive = useIsActive();
  const t = useTranslations('askMu.nav');

  return (
    <nav
      aria-label={t('main')}
      className={
        'bg-card fixed inset-x-0 bottom-0 z-30 border-t pb-[env(safe-area-inset-bottom)] md:hidden'
      }
    >
      <ul className={'flex'}>
        {[...SECTIONS, ACCOUNT].map(({ path, label, Icon }) => (
          <li className={'min-w-0 flex-1'} key={path}>
            <Link
              aria-current={isActive(path) ? 'page' : undefined}
              className={cn(
                'relative flex h-16 flex-col items-center justify-center gap-1 text-xs font-medium',
                isActive(path) ? 'text-primary' : 'text-muted-foreground',
              )}
              href={path}
            >
              {isActive(path) ? (
                <span
                  aria-hidden
                  className={
                    'bg-stamp absolute inset-x-3 top-0 h-0.5 rounded-b'
                  }
                />
              ) : null}

              <Icon className={'size-5'} />

              <Trans i18nKey={label} />
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
