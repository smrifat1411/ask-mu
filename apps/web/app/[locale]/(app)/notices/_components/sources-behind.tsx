import { TriangleAlert } from 'lucide-react';
import { getFormatter, getTranslations } from 'next-intl/server';

import { loadSourcesBehind } from '../_lib/server/notices.loader';

export async function SourcesBehind() {
  const [sources, format, t] = await Promise.all([
    loadSourcesBehind(),
    getFormatter(),
    getTranslations('askMu.notices'),
  ]);

  if (sources.length === 0) {
    return null;
  }

  return (
    <ul className={'mb-5 flex flex-col gap-2'}>
      {sources.map((source) => (
        <li
          className={
            'border-unverified bg-unverified-surface text-unverified flex gap-2 rounded-xl border border-dashed p-3 text-sm'
          }
          data-test={'source-behind'}
          key={source.name}
        >
          <TriangleAlert aria-hidden className={'mt-0.5 size-4 shrink-0'} />

          {source.last_success_at
            ? t('sourceBehind', {
                source: source.name,
                date: format.dateTime(new Date(source.last_success_at), {
                  dateStyle: 'medium',
                  timeStyle: 'short',
                }),
              })
            : t('sourceNeverUpdated', { source: source.name })}
        </li>
      ))}
    </ul>
  );
}
