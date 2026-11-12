import { ArrowLeft } from 'lucide-react';
import { useTranslations } from 'next-intl';

import { Link } from '@kit/i18n/navigation';
import { cn } from '@kit/ui/utils';

// Out of a page, back to the level above: the page slides away (shadcn-ui.css)
const BACK = ['nav-back'];

/**
 * The bar at the top of every screen. `band` is the navy one, for Chat only; there the title
 * is the brand, not a heading, so the screen's own welcome stays its one h1. A screen one
 * level down gets a back link.
 */
export function AppBar({
  title,
  backHref,
  backBelowLaptop = false,
  band = false,
  children,
}: React.PropsWithChildren<{
  title: React.ReactNode;
  backHref?: string;
  /** For a screen whose laptop layout shows the level above beside it */
  backBelowLaptop?: boolean;
  band?: boolean;
}>) {
  const t = useTranslations('askMu.nav');
  const Title = band ? 'p' : 'h1';

  return (
    <header
      className={cn(
        'sticky top-0 z-20 flex min-h-14 items-center gap-2 pr-2',
        backHref ? 'pl-2' : 'pl-4',
        backBelowLaptop && 'lg:pl-4',
        band ? 'bg-brand-band text-on-band' : 'bg-surface text-ink',
      )}
    >
      {backHref ? (
        <Link
          aria-label={t('back')}
          className={cn(
            'active:bg-brand-soft grid size-11 shrink-0 place-items-center rounded-full',
            backBelowLaptop && 'lg:hidden',
          )}
          href={backHref}
          transitionTypes={BACK}
        >
          <ArrowLeft aria-hidden className={'size-5'} strokeWidth={1.75} />
        </Link>
      ) : null}

      <Title className={'min-w-0 flex-1 text-[22px] leading-[30px] font-[650]'}>
        {title}
      </Title>

      {children}
    </header>
  );
}
