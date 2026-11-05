import Link from 'next/link';

import { cn } from '@kit/ui/utils';

// NOTE: a typeset wordmark until the project has a designed logo.
export function LogoImage({ className }: { className?: string }) {
  return (
    <span
      className={cn(
        'text-primary inline-flex items-baseline gap-1 text-xl font-bold tracking-tight',
        className,
      )}
    >
      Ask MU
      <span aria-hidden className={'bg-stamp size-1.5 rounded-full'} />
    </span>
  );
}

export function AppLogo({
  href,
  label,
  className,
}: {
  href?: string | null;
  className?: string;
  label?: string;
}) {
  if (href === null) {
    return <LogoImage className={className} />;
  }

  return (
    <Link aria-label={label ?? 'Ask MU home'} href={href ?? '/'}>
      <LogoImage className={className} />
    </Link>
  );
}
