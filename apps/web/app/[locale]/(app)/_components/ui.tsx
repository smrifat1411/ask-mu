import { CircleAlert, Search, TriangleAlert } from 'lucide-react';
import { useTranslations } from 'next-intl';

import { Link } from '@kit/i18n/navigation';
import { Skeleton } from '@kit/ui/skeleton';
import { cn } from '@kit/ui/utils';

import { DoelLottie, DoelMood } from '~/components/doel';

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
  'border-line-strong bg-surface-raised text-ink placeholder:text-ink-muted focus:border-ring focus:outline-ring min-h-12 w-full rounded-[8px] border px-3.5 text-base leading-6 focus:outline-2 focus:outline-offset-1 aria-[invalid=true]:border-stamp-ink disabled:opacity-60';

export const LABEL = 'text-[13px] leading-[18px] font-semibold';

const BUTTON =
  'inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-[14px] border border-transparent px-5 text-[15px] leading-5 font-semibold transition-transform duration-[120ms] active:scale-[0.97]';

export const BUTTON_PRIMARY = cn(BUTTON, 'bg-brand text-on-brand');

export const BUTTON_SECONDARY = cn(
  BUTTON,
  'border-line-strong bg-surface-raised text-ink',
);

export const BUTTON_GHOST = cn(BUTTON, 'text-brand bg-transparent');

export const BUTTON_DANGER = cn(BUTTON, 'bg-danger text-on-danger');

/** Add to a button class for the small one, as in a card's actions */
export const SMALL = 'min-h-10 w-auto rounded-[8px] px-4 text-sm';

export const TEXTAREA = cn(INPUT, 'min-h-[120px] resize-y py-3');

/** A form field: label, hint, the control, and its error under it in the stamp's ink */
export function Field({
  id,
  label,
  hint,
  error,
  children,
}: React.PropsWithChildren<{
  id: string;
  label: React.ReactNode;
  hint?: React.ReactNode;
  error?: React.ReactNode;
}>) {
  return (
    <div className={'flex min-w-0 flex-col gap-1.5'}>
      <label className={LABEL} htmlFor={id}>
        {label}
      </label>

      {hint ? <span className={HINT}>{hint}</span> : null}

      {children}

      {error ? (
        <span
          className={
            'text-stamp-ink flex items-center gap-1 text-[13px] leading-[18px] font-medium'
          }
          id={`${id}-error`}
          role={'alert'}
        >
          <CircleAlert {...ICON} className={'size-4 shrink-0'} />
          {error}
        </span>
      ) : null}
    </div>
  );
}

/** What a control inside Field needs to point at its error */
export function invalid(id: string, error: unknown) {
  return error
    ? { 'aria-invalid': true, 'aria-describedby': `${id}-error` }
    : {};
}

/** A row of a list: icon or initials, a title and line under it, something at the end */
export const ROW =
  'border-line text-ink flex min-h-14 items-center gap-3 border-t px-4 py-2 first:border-t-0';

export const ROW_LINK = cn(ROW, 'active:bg-brand-soft');

export const ROW_TITLE = 'text-[15px] leading-[22px] font-semibold';

export const ROW_SUB =
  'text-ink-muted text-[13px] leading-[18px] wrap-anywhere';

/** A person's initials: the first letter of their first and last names, or of an email */
export function initialsOf(name: string) {
  const words = name.split(/[\s@._-]+/).filter(Boolean);
  const letters = [words[0], words.length > 1 ? words.at(-1) : undefined]
    .map((word) => word?.match(/\p{L}/u)?.[0] ?? '')
    .join('');

  return letters.toUpperCase();
}

export const INITIALS =
  'bg-surface-sunken text-ink grid size-11 shrink-0 place-items-center rounded-full text-base leading-5 font-bold';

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

export const BADGE_SUCCESS = cn(BADGE, 'bg-success-surface text-success');

export const BADGE_PENDING = cn(BADGE, 'bg-brand-soft text-ink');

export const BADGE_REJECTED = cn(
  BADGE,
  'border-stamp-ink bg-surface-raised text-stamp-ink',
);

export const BADGE_QUIET = cn(BADGE, 'bg-surface-sunken text-ink-muted');

export function QuietBadge({ children }: React.PropsWithChildren) {
  return <span className={BADGE_QUIET}>{children}</span>;
}

const BANNER = {
  warn: 'bg-unverified-surface text-unverified',
  info: 'bg-brand-soft text-ink',
  success: 'bg-success-surface text-success',
};

/** A short message across the screen; the icon says what kind it is */
export function Banner({
  tone,
  icon,
  children,
  ...props
}: React.PropsWithChildren<{
  tone: keyof typeof BANNER;
  icon: React.ReactNode;
  'data-test'?: string;
}>) {
  return (
    <div
      className={cn(
        'flex items-start gap-2 rounded-[8px] px-3 py-2.5 text-sm leading-[22px] [&>svg]:mt-px [&>svg]:size-5 [&>svg]:shrink-0',
        BANNER[tone],
      )}
      {...props}
    >
      {icon}

      <div className={'min-w-0'}>{children}</div>
    </div>
  );
}

export function WarnBanner(
  props: React.PropsWithChildren<{ 'data-test'?: string }>,
) {
  return <Banner icon={<TriangleAlert {...ICON} />} tone={'warn'} {...props} />;
}

/** Facts in small sunken boxes side by side, as on the profile and approval cards */
export function Facts({
  items,
  wide = false,
}: {
  items: { label: React.ReactNode; value: React.ReactNode }[];
  /** Two boxes of equal width instead of the Student ID's wider first one */
  wide?: boolean;
}) {
  return (
    <dl
      className={cn(
        'm-0 grid gap-2',
        wide
          ? 'grid-cols-2'
          : 'grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)_minmax(0,0.9fr)]',
      )}
    >
      {items.map((item, index) => (
        <div
          className={'bg-surface-sunken min-w-0 rounded-[8px] px-2.5 py-2'}
          key={index}
        >
          <dt className={'text-ink-muted text-xs leading-4 font-medium'}>
            {item.label}
          </dt>

          <dd
            className={
              'm-0 text-[15px] leading-5 font-semibold wrap-anywhere tabular-nums'
            }
          >
            {item.value}
          </dd>
        </div>
      ))}
    </dl>
  );
}

/** Tabs that are links: the red mark under the open one, as under Admission */
export function TabNav({
  label,
  tabs,
}: {
  label: string;
  tabs: { key: string; href: string; label: string; current: boolean }[];
}) {
  return (
    <nav aria-label={label} className={'bg-surface border-line border-b px-4'}>
      <div
        className={'mx-auto flex max-w-[760px] gap-1 overflow-x-auto md:px-4'}
      >
        {tabs.map((tab) => (
          <Link
            aria-current={tab.current ? 'page' : undefined}
            className={cn(
              'flex min-h-11 items-center border-b-2 px-3 text-sm leading-5 font-semibold whitespace-nowrap',
              tab.current
                ? 'border-stamp text-ink'
                : 'text-ink-muted border-transparent',
            )}
            data-test={`tab-${tab.key}`}
            href={tab.href}
            key={tab.key}
          >
            {tab.label}
          </Link>
        ))}
      </div>
    </nav>
  );
}

/** Doel's empty animation over a short title, for a screen with nothing to show. */
/**
 * A region whose reads have not arrived: its final shape for the eye (so nothing moves when
 * the data lands), one word for a screen reader. A `<Suspense>` fallback or a `loading.tsx`.
 */
export function Waiting({
  className,
  children,
}: React.PropsWithChildren<{ className?: string }>) {
  const t = useTranslations('askMu.nav');

  return (
    <div className={className} data-test={'waiting'} role={'status'}>
      <span className={'sr-only'}>{t('loading')}</span>
      <div aria-hidden className={'contents'}>
        {children}
      </div>
    </div>
  );
}

/** An answer card waiting: a title and a few lines, the source line at its foot. */
export function CardSkeleton({ lines = 3 }: { lines?: number }) {
  return (
    <div className={CARD}>
      <div className={'flex flex-col gap-2.5 p-4'}>
        <Skeleton className={'h-6 w-3/4'} />
        {Array.from({ length: lines }, (_, line) => (
          <Skeleton
            className={cn('h-4', line === lines - 1 ? 'w-2/3' : 'w-full')}
            key={line}
          />
        ))}
      </div>
      <div className={'border-line border-t px-4 py-2.5'}>
        <Skeleton className={'h-4 w-1/3'} />
      </div>
    </div>
  );
}

/** Rows of a list waiting, in the list's own frame: the kit's five. `lead`: initials first. */
export function RowsSkeleton({
  rows = 5,
  lead = false,
}: {
  rows?: number;
  lead?: boolean;
}) {
  return (
    <div className={LIST}>
      {Array.from({ length: rows }, (_, row) => (
        <div className={ROW} key={row}>
          {lead ? (
            <Skeleton className={'size-11 shrink-0 rounded-full'} />
          ) : null}
          <div className={'flex min-w-0 flex-1 flex-col gap-2'}>
            <Skeleton className={'h-4 w-3/5'} />
            <Skeleton className={'h-3 w-2/5'} />
          </div>
        </div>
      ))}
    </div>
  );
}

export function EmptyState({
  title,
  text,
  mood = 'empty',
  children,
  ...props
}: React.PropsWithChildren<{
  title: React.ReactNode;
  text?: React.ReactNode;
  // 'success' when an empty list is the good news, as To do on Questions is
  mood?: DoelMood;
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
        <DoelLottie className={'size-[104px]'} mood={mood} />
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
