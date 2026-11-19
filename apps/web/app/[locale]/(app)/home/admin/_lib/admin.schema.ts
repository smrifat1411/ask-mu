import * as z from 'zod';

import { Constants } from '@kit/supabase/database';

export const ROLES = Constants.public.Enums.ask_mu_role;

// The two states an admin sets. Pending and rejected come from the approval flow.
export const ADMIN_STATUSES = ['approved', 'suspended'] as const;

export const AutoApproveSchema = z.object({ on: z.boolean() });

export const UpdateUserSchema = z.object({
  accountId: z.uuid(),
  role: z.enum(ROLES),
  status: z.enum(ADMIN_STATUSES).optional(),
  office: z.string().trim().max(200),
});

// Accounts the admin makes while sign-in is email and password; the password is made
// on the server and shown once
export const CreateUserSchema = z.object({
  email: z.string().trim().toLowerCase().max(320).pipe(z.email()),
});

export const SetPasswordSchema = z.object({
  accountId: z.uuid(),
});

export const REPORT_STATUSES = ['open', 'fixed', 'dismissed'] as const;

export const ReportStatusSchema = z.object({
  id: z.uuid(),
  status: z.enum(REPORT_STATUSES),
});

// Links get edited by hand, so a bad value falls back, never an error
export const AdminParamsSchema = z.object({
  q: z
    .string()
    .trim()
    .max(200)
    .transform((value) => value.replaceAll('\0', '') || undefined)
    .optional()
    .catch(undefined),
  page: z.coerce.number().int().min(1).max(10000).catch(1),
  before: z.coerce.number().int().min(1).optional().catch(undefined),
  tab: z.enum(['todo', 'log', 'taught']).catch('todo'),
});

// Where a taught question comes from (Batch 19c); the database reads it from there
export const TEACH_SOURCES = ['unanswered', 'report', 'log'] as const;

export const QuestionSourceSchema = z.object({
  source: z.enum(TEACH_SOURCES),
  // A uuid, or the log's number
  id: z.string().regex(/^[\da-f-]{1,36}$/),
});

export const TeachSchema = QuestionSourceSchema.extend({
  contentKey: z.string().min(1).max(200),
});

export const IdSchema = z.object({ id: z.uuid() });

// The choices on Sources; the database refuses others, and a daily source keeps its day
export const SOURCE_EVERY = [5, 15, 30, 60] as const;

export const SourceSettingsSchema = z.object({
  id: z.uuid(),
  every: z.number().int().positive(),
  active: z.boolean(),
});

export const AUDIT_AREAS = [
  'answers',
  'notices',
  'accounts',
  'questions',
  'knowledge',
  'settings',
  'sources',
] as const;

const DAY = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .optional()
  .catch(undefined);

// The audit filters. An empty form field arrives as '' and falls back to no filter.
export const AuditParamsSchema = z.object({
  before: z.coerce.number().int().min(1).optional().catch(undefined),
  who: z
    .union([z.literal('system'), z.uuid()])
    .optional()
    .catch(undefined),
  area: z.enum(AUDIT_AREAS).optional().catch(undefined),
  from: DAY,
  to: DAY,
});

export type AuditParams = z.infer<typeof AuditParamsSchema>;

/** The filters as a query string, for the next page and the CSV link */
export function auditQuery({ who, area, from, to }: AuditParams) {
  return new URLSearchParams(
    Object.entries({ who, area, from, to }).filter(
      (entry): entry is [string, string] => Boolean(entry[1]),
    ),
  ).toString();
}
