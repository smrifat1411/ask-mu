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

// The 32 topics of the AI spec, the same list as the database check
export const TOPICS = [
  'routine_today',
  'next_class',
  'class_room',
  'teacher_schedule',
  'free_room',
  'exam_date',
  'exam_seat',
  'academic_calendar',
  'next_bus',
  'live_bus',
  'bus_route',
  'latest_notice',
  'notice_search',
  'programmes',
  'eligibility',
  'fees',
  'scholarship',
  'admission_steps',
  'admission_deadline',
  'certificate',
  'transcript',
  'one_stop',
  'library',
  'career',
  'about_university',
  'clubs',
  'find_teacher',
  'find_office',
  'greeting',
  'thanks',
  'bot_identity',
  'out_of_scope',
] as const;

export const AssignTopicSchema = z.object({
  id: z.uuid(),
  topic: z.enum(TOPICS).nullable(),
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
  show: z.enum(['open', 'all']).catch('open'),
});

export const AUDIT_AREAS = [
  'answers',
  'notices',
  'accounts',
  'questions',
  'knowledge',
  'settings',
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
