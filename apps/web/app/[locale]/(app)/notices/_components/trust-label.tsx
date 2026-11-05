import { BadgeCheck, CircleDashed } from 'lucide-react';

import { Trans } from '@kit/ui/trans';
import { cn } from '@kit/ui/utils';

import { Database } from '~/lib/database.types';

// Official wears the university's colour. Unverified is dashed on purpose:
// the difference must read without relying on colour alone.
export function TrustLabel({
  trust,
}: {
  trust: Database['public']['Enums']['ask_mu_trust'];
}) {
  const Icon = trust === 'official' ? BadgeCheck : CircleDashed;

  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-xs font-medium',
        trust === 'official'
          ? 'bg-secondary text-primary'
          : 'border-unverified bg-unverified-surface text-unverified border border-dashed',
      )}
      data-test={`notice-trust-${trust}`}
    >
      <Icon aria-hidden className={'size-3.5'} />

      <Trans i18nKey={`askMu.notices.trust.${trust}`} />
    </span>
  );
}
