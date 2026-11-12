import { Search, TriangleAlert } from 'lucide-react';

import { Link } from '@kit/i18n/navigation';
import { cn } from '@kit/ui/utils';

import { DoelLottie } from '~/components/doel';

// The design system's shared parts, as Tailwind classes on the tokens in theme.css

export const ICON = { 'aria-hidden': true, strokeWidth: 1.75 } as const;

export const CARD =
  'border-line bg-surface-raised shadow-elev-1 overflow-hidden rounded-[14px] border';

export const LIST =
  'border-line bg-surface-raised overflow-hidden rounded-[14px] border';

export const LINK =
  'text-brand inline-flex min-h-9 items-center gap-1 text-[13px] leading-[18px] font-semibold';

export const EYEBROW =
  'text-ink-muted text-xs leading-4 font-semibold tracking-[0.06em] uppercase';

export const HINT = 'text-ink-muted text-[13px] leading-[18px]';

export const TAGLINE = 'text-ink-muted text-sm leading-[22px]';

export const INPUT =
  'border-line-strong bg-surface-raised text-ink placeholder:text-ink-muted focus:border-ring focus:outline-ring min-h-12 w-full rounded-[8px] border px-3.5 text-base leading-6 focus:outline-2 focus:outline-offset-1';

export const LABEL = 'text-[13px] leading-[18px] font-semibold';

const BUTTON =
  'inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-[14px] border border-transparent px-5 text-[15px] leading-5 font-semibold transition-transform duration-[120ms] active:scale-[0.97]';

export const BUTTON_PRIMARY = cn(BUTTON, 'bg-brand text-on-brand');

export const BUTTON_SECONDARY = cn(
  BUTTON,
  'border-line-strong bg-surface-raised text-ink',
);

export const BUTTON_GHOST = cn(BUTTON, 'text-brand bg-transparent');

const BADGE =
  'inline-flex min-h-6 items-center gap-1 rounded-full border border-transparent px-2.5 text-xs leading-4 font-semibold tracking-[0.01em] whitespace-nowrap';

export const BADGE_OFFICIAL = cn(
  BADGE,
  'border-line bg-surface-raised text-ink',
);

export const BADGE_UNVERIFIED = cn(
  BADGE,
  'bg-unverified-surface text-unverified',
);

export function QuietBadge({ children }: React.PropsWithChildren) {
  return (
    <span className={cn(BADGE, 'bg-surface-sunken text-ink-muted')}>
      {children}
    </span>
  );
}

export function WarnBanner({
  children,
  ...props
}: React.PropsWithChildren<{ 'data-test'?: string }>) {
  return (
    <p
      className={
        'bg-unverified-surface text-unverified flex items-start gap-2 rounded-[8px] px-3 py-2.5 text-sm leading-[22px]'
      }
      {...props}
    >
      <TriangleAlert {...ICON} className={'mt-px size-5 shrink-0'} />

      <span>{children}</span>
    </p>
  );
}

/** Doel's empty animation over a short title, for a screen with nothing to show. */
export function EmptyState({
  title,
  text,
  children,
  ...props
}: React.PropsWithChildren<{
  title: React.ReactNode;
  text?: React.ReactNode;
  'data-test'?: string;
}>) {
  return (
    <div
      className={'flex flex-col items-center gap-3 px-6 py-8 text-center'}
      {...props}
    >
      <span
        className={
          'bg-mascot-plate grid size-[120px] place-items-center rounded-full'
        }
      >
        <DoelLottie className={'size-[104px]'} mood={'empty'} />
      </span>

      <h2 className={'text-lg leading-[26px] font-semibold text-balance'}>
        {title}
      </h2>

      {text ? (
        <p className={'text-ink-muted max-w-[32ch] text-sm leading-[22px]'}>
          {text}
        </p>
      ) : null}

      {children}
    </div>
  );
}

/** The search box: the icon inside on the left, Enter (the keyboard's search key) sends. */
export function SearchField({
  label,
  ...props
}: React.ComponentProps<'input'> & { label: string }) {
  return (
    <div className={'relative'}>
      <Search
        {...ICON}
        className={
          'text-ink-muted pointer-events-none absolute top-3.5 left-3.5 size-5'
        }
      />

      <input
        aria-label={label}
        className={cn(INPUT, 'pl-11')}
        enterKeyHint={'search'}
        maxLength={200}
        placeholder={label}
        type={'search'}
        {...props}
      />
    </div>
  );
}

/** A row of chips that scrolls sideways; each chip is a link, the open one filled. */
export function ChipNav({
  label,
  chips,
}: {
  label: string;
  chips: { key: string; href: string; label: string; current: boolean }[];
}) {
  return (
    <nav
      aria-label={label}
      className={'flex [scrollbar-width:none] gap-2 overflow-x-auto pb-0.5'}
    >
      {chips.map((chip) => (
        <Link
          aria-current={chip.current ? 'page' : undefined}
          className={
            'border-line bg-surface-raised text-ink aria-[current=page]:border-brand aria-[current=page]:bg-brand aria-[current=page]:text-on-brand inline-flex min-h-9 shrink-0 items-center rounded-full border px-3.5 text-sm leading-5 font-medium whitespace-nowrap transition-colors duration-[120ms]'
          }
          data-test={`chip-${chip.key}`}
          href={chip.href}
          key={chip.key}
        >
          {chip.label}
        </Link>
      ))}
    </nav>
  );
}
