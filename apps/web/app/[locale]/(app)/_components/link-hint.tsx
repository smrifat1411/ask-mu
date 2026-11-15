'use client';

import { useLinkStatus } from 'next/link';

import { cn } from '@kit/ui/utils';

/**
 * Inside a link: shows that the pressed link is still opening, for a route the server has to
 * answer first (no `loading.tsx`). Next.js `useLinkStatus`; the CSS keeps it unseen for
 * 100 ms (`.link-hint`).
 */
export function LinkHint({ className }: { className?: string }) {
  const { pending } = useLinkStatus();

  return (
    <span
      aria-hidden
      className={cn('link-hint', pending && 'is-pending', className)}
      data-test={pending ? 'link-pending' : undefined}
    />
  );
}
