import * as z from 'zod';

import { Constants } from '@kit/supabase/database';

export const JOINABLE_ROLES = [
  'student',
  'teacher',
  'staff',
  'driver',
] as const;

export const DEPARTMENTS = Constants.public.Enums.ask_mu_department;

export const OnboardingSchema = z
  .object({
    role: z.enum(JOINABLE_ROLES),
    department: z.enum(DEPARTMENTS).optional(),
    studentId: z.string().trim().toUpperCase(),
    batch: z.string().trim(),
    consent: z
      .boolean()
      .refine((value) => value, 'askMu.errors.consentRequired'),
  })
  .superRefine((value, ctx) => {
    const needsDepartment =
      value.role === 'student' || value.role === 'teacher';

    if (needsDepartment && !value.department) {
      ctx.addIssue({
        code: 'custom',
        path: ['department'],
        message: 'askMu.errors.departmentRequired',
      });
    }

    if (value.role !== 'student') {
      return;
    }

    if (!/^[A-Z0-9][A-Z0-9-]{3,19}$/.test(value.studentId)) {
      ctx.addIssue({
        code: 'custom',
        path: ['studentId'],
        message: 'askMu.errors.invalidStudentId',
      });
    }

    if (!/^[0-9]{1,3}$/.test(value.batch)) {
      ctx.addIssue({
        code: 'custom',
        path: ['batch'],
        message: 'askMu.errors.invalidBatch',
      });
    }
  });
