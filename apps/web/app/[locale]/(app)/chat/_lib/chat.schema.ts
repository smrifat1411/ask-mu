import * as z from 'zod';

export const MAX_MESSAGE = 500; // FR-CHT-09

// The model service limit on a text, and more than any row needs in any style
const MAX_ANSWER = 4000;

export const LANGUAGES = ['english', 'bangla', 'banglish'] as const;

export type Language = (typeof LANGUAGES)[number];

export const CHANNELS = ['app', 'widget'] as const;

export type Channel = (typeof CHANNELS)[number];

export const MessageSchema = z.object({
  text: z.string().trim().min(1),
  // The style of the last reply, for replies that must not wait for the model
  language: z.enum(LANGUAGES).optional(),
  // The widget's copy (/embed) or the app, for analytics only
  channel: z.enum(CHANNELS).default('app'),
  // The answer just before and the question that found it, for a follow-on (Batch 19d).
  // Only an approved row is ever read by its key, and the question is only shown back.
  previous: z
    .object({
      key: z.string().min(1).max(200),
      question: z.string().trim().min(1).max(MAX_ANSWER),
    })
    .optional(),
});

export const VoteSchema = z.object({
  contentKey: z.string().min(1).max(200),
});

// A 👎: why, and an optional note (Batch 19c)
export const ReportSchema = VoteSchema.extend({
  message: z.string().trim().min(1).max(MAX_ANSWER),
  answer: z.string().trim().min(1).max(MAX_ANSWER),
  reason: z.enum(['missed', 'wrong']),
  note: z.string().trim().max(500).optional(),
});

// Counts what the model service counts: code points, so an emoji is one
export function messageLength(text: string) {
  return [...text.trim()].length;
}
