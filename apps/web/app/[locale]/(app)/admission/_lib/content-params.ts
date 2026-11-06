import * as z from 'zod';

export const DIRECTORY_PAGE_SIZE = 30;

// Links get shared and edited by hand, so a bad value is dropped, never an error
const ContentParamsSchema = z.object({
  lang: z.enum(['en', 'bn']).catch('en'),
  q: z
    .string()
    .trim()
    .max(200)
    // Postgres refuses a NUL byte in text
    .transform((value) => value.replaceAll('\0', '') || undefined)
    .optional()
    .catch(undefined),
  page: z.coerce.number().int().min(1).max(100000).catch(1),
});

export type ContentParams = z.output<typeof ContentParamsSchema>;
export type ContentLanguage = ContentParams['lang'];

export function parseContentParams(params: Record<string, unknown>) {
  return ContentParamsSchema.parse(params);
}

export function contentHref(
  path: string,
  params: ContentParams,
  changes: Partial<ContentParams> = {},
) {
  const next = { ...params, ...changes };
  const query = new URLSearchParams();

  if (next.q) {
    query.set('q', next.q);
  }

  if (next.lang === 'bn') {
    query.set('lang', 'bn');
  }

  if (next.page > 1) {
    query.set('page', String(next.page));
  }

  return query.size ? `${path}?${query}` : path;
}
