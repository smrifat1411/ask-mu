import { getFormatter, getTranslations } from 'next-intl/server';

import { WarnBanner } from '../../_components/ui';
import { loadSourcesBehind } from '../_lib/server/notices.loader';

export async function SourcesBehind() {
  const [sources, format, t] = await Promise.all([
    loadSourcesBehind(),
    getFormatter(),
    getTranslations('askMu.notices'),
  ]);

  return sources.map((source) => (
    <WarnBanner data-test={'source-behind'} key={source.name}>
      {source.last_success_at
        ? t('sourceBehind', {
            source: source.name,
            date: format.dateTime(new Date(source.last_success_at), {
              dateStyle: 'medium',
              timeStyle: 'short',
            }),
          })
        : t('sourceNeverUpdated', { source: source.name })}
    </WarnBanner>
  ));
}
