import Link from 'next/link';

import { cn } from '@kit/ui/utils';

// NOTE: a plain wordmark until the project has a designed logo.
export function LogoImage({ className }: { className?: string }) {
  return (
    <span
      className={cn(
        'text-primary text-xl font-semibold tracking-tight',
        className,
      )}
    >
      Ask MU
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
    <Link
      aria-label={label ?? 'Home Page'}
      href={href ?? '/'}
      prefetch={true}
      className="mx-auto md:mx-0"
    >
      <LogoImage className={className} />
    </Link>
  );
}
