import { useTranslations } from 'next-intl';

import { Link } from '@kit/i18n/navigation';
import { cn } from '@kit/ui/utils';

import pathsConfig from '~/config/paths.config';

const TABS = [
  { key: 'admission', href: pathsConfig.app.admission },
  { key: 'services', href: pathsConfig.app.services },
] as const;

/** Services lives under Admission: two pages, one tab strip, the red mark under the open one. */
export function AdmissionTabs({
  current,
}: {
  current: 'admission' | 'services';
}) {
  const t = useTranslations('askMu.nav');

  return (
    <nav
      aria-label={t('admission')}
      className={'bg-surface border-line border-b px-4'}
    >
      <div
        className={'mx-auto flex max-w-[760px] gap-1 overflow-x-auto md:px-4'}
      >
        {TABS.map(({ key, href }) => (
          <Link
            aria-current={current === key ? 'page' : undefined}
            className={cn(
              'flex min-h-11 items-center border-b-2 px-3 text-sm leading-5 font-semibold whitespace-nowrap',
              current === key
                ? 'border-stamp text-ink'
                : 'text-ink-muted border-transparent',
            )}
            data-test={`tab-${key}`}
            href={href}
            key={key}
          >
            {t(key)}
          </Link>
        ))}
      </div>
    </nav>
  );
}
