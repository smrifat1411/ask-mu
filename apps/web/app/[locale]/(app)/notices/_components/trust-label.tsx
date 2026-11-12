import { TriangleAlert } from 'lucide-react';

import { Trans } from '@kit/ui/trans';

import { Database } from '~/lib/database.types';

import { Seal } from '../../_components/seal';
import { BADGE_OFFICIAL, BADGE_UNVERIFIED, ICON } from '../../_components/ui';

// Official carries the red seal, Unverified the warning sign, and both say it in words:
// the difference never rests on colour alone
export function TrustLabel({
  trust,
}: {
  trust: Database['public']['Enums']['ask_mu_trust'];
}) {
  const official = trust === 'official';

  return (
    <span
      className={official ? BADGE_OFFICIAL : BADGE_UNVERIFIED}
      data-test={`notice-trust-${trust}`}
    >
      {official ? (
        <Seal className={'size-3.5'} />
      ) : (
        <TriangleAlert {...ICON} className={'size-3.5'} />
      )}

      <Trans i18nKey={`askMu.notices.trust.${trust}`} />
    </span>
  );
}
