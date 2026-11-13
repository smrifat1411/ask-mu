import * as z from 'zod';

export const BUCKET = 'knowledge_files';
export const MAX_FILE_BYTES = 10 * 1024 * 1024;

// What the page uploads: the admin's user id, then a random name
export const UPLOAD_PATH = /^[0-9a-f-]{36}\/[0-9a-f-]{36}\.pdf$/;

// The same limits as ask_mu_add_knowledge, which checks them again
export const PartSchema = z.object({
  title: z.string().trim().min(1).max(300),
  body: z.string().trim().min(1).max(5000),
  lang: z.enum(['en', 'bn']),
  page: z.number().int().min(1).max(10000).nullable(),
});

export type Part = z.output<typeof PartSchema>;

export const SOURCE_KINDS = ['pdf', 'page', 'telegram', 'text'] as const;

export type SourceKind = (typeof SOURCE_KINDS)[number];

// A source to read: a new one, or a new version of `source`
export const ReadSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('pdf'),
    path: z.string().regex(UPLOAD_PATH),
    name: z.string().trim().min(1).max(200),
    source: z.uuid().nullable(),
  }),
  z.object({
    kind: z.literal('link'),
    url: z.url().max(2000),
    source: z.uuid().nullable(),
  }),
  z.object({
    kind: z.literal('text'),
    title: z.string().trim().min(1).max(300),
    body: z.string().trim().min(1).max(5000),
    note: z.string().trim().max(300),
    source: z.uuid().nullable(),
  }),
]);

export const AddSchema = z.object({
  source: z.uuid().nullable(),
  kind: z.enum(SOURCE_KINDS),
  name: z.string().trim().min(1).max(300),
  url: z.url().max(2000).nullable(),
  path: z.string().regex(UPLOAD_PATH).nullable(),
  parts: z.array(PartSchema).min(1).max(200),
});

export const SourceIdSchema = z.object({ id: z.uuid() });

export const PathSchema = z.object({ path: z.string().regex(UPLOAD_PATH) });

export const CAUGHT = [
  'bijoy',
  'scan',
  'unreadable',
  'empty',
  'link',
  'unreachable',
] as const;

export type Caught = (typeof CAUGHT)[number];

export type PartState = 'new' | 'changed' | 'same' | 'gone';

// What reading found: the parts with what sending each would do, or why nothing was read
export type ReadResult =
  | { caught: Caught }
  | {
      caught: null;
      source: {
        kind: SourceKind;
        name: string;
        url: string | null;
        path: string | null;
      };
      pages: number;
      cut: boolean;
      parts: (Part & { state: PartState })[];
      gone: string[];
    };

// Bangla letters against Latin ones, as the model service decides for a PDF's parts
export function languageOf(text: string): 'en' | 'bn' {
  const bangla = text.match(/[ঀ-৿]/g)?.length ?? 0;
  const latin = text.match(/[A-Za-z]/g)?.length ?? 0;

  return bangla > latin ? 'bn' : 'en';
}
