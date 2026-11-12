import { cn } from '@kit/ui/utils';

/** The reviewed seal: the university's red as a thin mark. */
export function Seal({ className }: { className?: string }) {
  return (
    <svg
      aria-hidden
      className={cn(
        'stroke-stamp size-4 shrink-0 fill-none [stroke-width:1.75] [stroke-linecap:round] [stroke-linejoin:round]',
        className,
      )}
      viewBox={'0 0 16 16'}
    >
      <circle cx={8} cy={8} r={6.5} />
      <path d={'m5.2 8.2 1.9 1.9 3.7-3.9'} />
    </svg>
  );
}
