import * as z from 'zod';

import { isAdmin, loadAskMuProfile } from '~/lib/server/ask-mu-profile';

import { CsvCell, csvResponse } from '../../_lib/csv';
import { AnalyticsParamsSchema, loadAnalytics, rate } from '../_lib/analytics';

const TABLES = ['trend', 'misses', 'who', 'rows'] as const;

const share = (value: number | null) =>
  value === null ? null : Math.round(value * 1000) / 10;

/** One Analytics table as CSV, with the database's own codes so a sheet can sort them. */
export async function GET(request: Request) {
  const profile = await loadAskMuProfile();

  if (!isAdmin(profile)) {
    return new Response(null, { status: 404 });
  }

  const params = Object.fromEntries(new URL(request.url).searchParams);
  const { days, who } = AnalyticsParamsSchema.parse(params);
  const table = z.enum(TABLES).catch('trend').parse(params.table);
  const data = await loadAnalytics(days);
  const name = `ask-mu-${table}-${days}-days.csv`;

  if (table === 'trend') {
    return csvResponse(name, [
      ['date', 'answered', 'not_answered', 'greetings_and_out_of_scope'],
      ...data.days.map((d) => [d.day, d.answered, d.missed, d.other]),
    ]);
  }

  if (table === 'misses') {
    return csvResponse(name, [
      ['topic', 'not_sure', 'not_yet', 'total'],
      ...data.misses.map((m) => [
        m.topic,
        m.unsure,
        m.not_yet,
        m.unsure + m.not_yet,
      ]),
      ...(data.down > 0 ? [['service_down', 0, 0, data.down]] : []),
    ]);
  }

  if (table === 'who') {
    const rows: CsvCell[][] = [
      ['group_by', 'group', 'questions', 'answered', 'answer_rate_percent'],
    ];

    if (data.audience) {
      for (const key of ['guest', 'signed_in'] as const) {
        rows.push(['audience', key, data.audience[key].questions, null, null]);
      }

      for (const g of data.groups.filter((group) => group.dimension === who)) {
        rows.push([
          who,
          g.key === 'smaller' ? 'smaller groups (under 5 accounts)' : g.key,
          g.questions,
          g.answered,
          share(rate(g)),
        ]);
      }
    }

    return csvResponse(`ask-mu-who-asks-${who}-${days}-days.csv`, rows);
  }

  return csvResponse(name, [
    ['key', 'title_en', 'title_bn', 'answers'],
    ...data.rows.map((r) => [r.key, r.title_en, r.title_bn, r.answers]),
  ]);
}
