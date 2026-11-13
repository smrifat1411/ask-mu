import * as z from 'zod';

import { getSupabaseServerClient } from '@kit/supabase/server-client';

export const RANGES = [7, 30, 90] as const;

export const DIMENSIONS = ['role', 'department', 'batch'] as const;

export type Dimension = (typeof DIMENSIONS)[number];

// Links get edited by hand, so a bad value falls back, never an error
export const AnalyticsParamsSchema = z.object({
  days: z.coerce
    .number()
    .pipe(z.union(RANGES.map((n) => z.literal(n))))
    .catch(30),
  who: z.enum(DIMENSIONS).catch('role'),
});

export type Counts = {
  questions: number;
  answered: number;
  // Questions about the university: answered, not sure, not yet, service down
  asked: number;
  people: number;
  median_ms: number | null;
};

export type Day = {
  day: string;
  answered: number;
  missed: number;
  other: number;
};

/** What ask_mu_analytics returns. Groups under 5 accounts are already folded there. */
export type Analytics = {
  from: string;
  to: string;
  now: Counts;
  before: Counts | null;
  days: Day[];
  misses: { topic: string | null; unsure: number; not_yet: number }[];
  down: number;
  accounts: number;
  audience: Record<
    'guest' | 'signed_in',
    { questions: number; people: number }
  > | null;
  groups: {
    dimension: Dimension;
    key: string;
    questions: number;
    answered: number;
    asked: number;
  }[];
  rows: {
    key: string;
    title_en: string | null;
    title_bn: string | null;
    answers: number;
  }[];
  reports_open: number;
  drafts: number;
};

export async function loadAnalytics(days: number) {
  const { data, error } = await getSupabaseServerClient().rpc(
    'ask_mu_analytics',
    { p_days: days },
  );

  if (error) {
    throw error;
  }

  return data as unknown as Analytics;
}

/** Answered out of questions about the university, or null when there were none. */
export function rate({ answered, asked }: { answered: number; asked: number }) {
  return asked === 0 ? null : answered / asked;
}

/**
 * 90 days as weeks, so a bar never gets thinner than a finger can find. The weeks end on
 * today, so the last one is whole and the first holds what is left over.
 */
export function buckets(days: Day[]) {
  if (days.length <= 31) {
    return days.map((day) => ({ ...day, week: false }));
  }

  const weeks = [];

  for (let end = days.length; end > 0; end -= 7) {
    const week = days.slice(Math.max(0, end - 7), end);

    weeks.unshift({
      day: week[0]!.day,
      answered: week.reduce((sum, d) => sum + d.answered, 0),
      missed: week.reduce((sum, d) => sum + d.missed, 0),
      other: week.reduce((sum, d) => sum + d.other, 0),
      week: true,
    });
  }

  return weeks;
}
