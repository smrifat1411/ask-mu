import * as z from 'zod';

import { Constants } from '@kit/supabase/database';

import pathsConfig from '~/config/paths.config';

export const NOTICE_CATEGORIES = Constants.public.Enums.ask_mu_notice_category;
export const DEPARTMENTS = Constants.public.Enums.ask_mu_department;

export const PAGE_SIZE = 20;

// Filter links get shared and edited by hand, so a bad value is dropped, never an error
const NoticeFiltersSchema = z.object({
  q: z
    .string()
    .trim()
    .max(200)
    .transform((value) => value || undefined)
    .optional()
    .catch(undefined),
  category: z.enum(NOTICE_CATEGORIES).optional().catch(undefined),
  department: z.enum(DEPARTMENTS).optional().catch(undefined),
  batch: z
    .string()
    .regex(/^[0-9]{1,3}$/)
    .optional()
    .catch(undefined),
  from: z.iso.date().optional().catch(undefined),
  to: z.iso.date().optional().catch(undefined),
  page: z.coerce.number().int().min(1).max(100000).catch(1),
});

export type NoticeFilters = z.output<typeof NoticeFiltersSchema>;

export function parseNoticeFilters(params: Record<string, unknown>) {
  return NoticeFiltersSchema.parse({ ...params, page: params.page ?? 1 });
}

export function noticesHref(
  filters: NoticeFilters,
  changes: Partial<NoticeFilters> = {},
) {
  const params = new URLSearchParams();

  // Any change of filter goes back to the first page
  const next = { ...filters, page: 1, ...changes };

  for (const [key, value] of Object.entries(next)) {
    if (value && !(key === 'page' && value === 1)) {
      params.set(key, String(value));
    }
  }

  const query = params.toString();

  return query
    ? `${pathsConfig.app.notices}?${query}`
    : pathsConfig.app.notices;
}

/**
 * Each word must appear, in any order, so "exam routine" finds "Examination Routine".
 * NFC matches notices.search_text. Like wildcards typed by the user are escaped,
 * and * is removed because PostgREST reads it as a wildcard too.
 */
export function searchPatterns(q?: string) {
  return (q ?? '')
    .normalize('NFC')
    .replaceAll('*', ' ')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 8)
    .map((word) => `%${word.replace(/[\\%_]/g, '\\$&')}%`);
}
