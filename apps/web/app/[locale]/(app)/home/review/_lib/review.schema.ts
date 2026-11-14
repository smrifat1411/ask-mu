import * as z from 'zod';

export const ContentKeySchema = z.object({ key: z.string().min(1).max(200) });

export const NoticeIdSchema = z.object({ id: z.uuid() });

// The same limits as ask_mu_edit_content, which checks them again. One language may be
// left empty (both its fields), as an uploaded row is; half of one may not.
const title = z.string().trim().max(300);
const body = z.string().trim().max(5000);

export const EditContentSchema = z
  .object({
    key: z.string().min(1).max(200),
    titleEn: title,
    titleBn: title,
    bodyEn: body,
    bodyBn: body,
    contact: z.string().trim().max(300),
  })
  .refine(
    (row) =>
      !row.titleEn === !row.bodyEn &&
      !row.titleBn === !row.bodyBn &&
      Boolean(row.titleEn || row.titleBn),
    { message: 'ask_mu_invalid_input' },
  );

export const REVIEW_STATES = [
  'draft',
  'flagged',
  'auto',
  'approved',
  'rejected',
] as const;

export const REVIEW_KINDS = [
  'all',
  'admission',
  'service',
  'directory',
] as const;

export const REVIEW_PAGE_SIZE = 20;

// Links get edited by hand, so a bad value falls back, never an error
export const ReviewParamsSchema = z.object({
  tab: z.enum(['answers', 'notices']).catch('answers'),
  state: z.enum(REVIEW_STATES).catch('draft'),
  kind: z.enum(REVIEW_KINDS).catch('all'),
  page: z.coerce.number().int().min(1).max(10000).catch(1),
  // One row, whatever its state, from Questions' "Open the answer" (Batch 19c)
  key: z.string().min(1).max(200).optional().catch(undefined),
});

export type ReviewParams = z.output<typeof ReviewParamsSchema>;

export function reviewHref(path: string, params: ReviewParams) {
  const query = new URLSearchParams();

  if (params.tab !== 'answers') {
    query.set('tab', params.tab);
  }

  if (params.state !== 'draft') {
    query.set('state', params.state);
  }

  if (params.kind !== 'all') {
    query.set('kind', params.kind);
  }

  if (params.page > 1) {
    query.set('page', String(params.page));
  }

  return query.size ? `${path}?${query}` : path;
}
