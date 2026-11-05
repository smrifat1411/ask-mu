import * as z from 'zod';

import { Constants } from '@kit/supabase/database';

export const NOTICE_CATEGORIES = Constants.public.Enums.ask_mu_notice_category;
export const DEPARTMENTS = Constants.public.Enums.ask_mu_department;

// Channels a person can forward from. The website is collected, never forwarded.
export const FORWARD_CHANNELS = [
  'whatsapp',
  'telegram',
  'facebook',
  'classroom',
  'other',
] as const;

export const CHANNELS = ['manual', ...FORWARD_CHANNELS] as const;

export const MAX_FILE_BYTES = 10 * 1024 * 1024;

export const FILE_TYPES: Record<string, string> = {
  'application/pdf': 'pdf',
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
};

const optionalLink = z
  .union([
    z.url({
      protocol: /^https?$/,
      error: 'askMu.errors.invalidLink',
    }),
    z.literal(''),
  ])
  .optional();

export const NoticeSchema = z.object({
  title: z
    .string()
    .trim()
    .min(3, 'askMu.errors.titleLength')
    .max(300, 'askMu.errors.titleLength'),
  body: z.string().trim().max(10000, 'askMu.errors.bodyLength').optional(),
  category: z.enum(NOTICE_CATEGORIES),
  channel: z.enum(CHANNELS),
  publishedOn: z.iso.date('askMu.errors.invalidDate'),
  department: z.union([z.enum(DEPARTMENTS), z.literal('')]).optional(),
  batch: z
    .string()
    .trim()
    .regex(/^[0-9]{0,3}$/, 'askMu.errors.invalidBatch')
    .optional(),
  originalUrl: optionalLink,
  attachmentUrl: optionalLink,
});
