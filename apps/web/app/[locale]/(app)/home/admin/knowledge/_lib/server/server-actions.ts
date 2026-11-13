'use server';

import { revalidatePath } from 'next/cache';

import { authActionClient } from '@kit/next/safe-action';
import { getSupabaseServerAdminClient } from '@kit/supabase/server-admin-client';
import { getSupabaseServerClient } from '@kit/supabase/server-client';

import pathsConfig from '~/config/paths.config';
import {
  isAdmin,
  loadAskMuProfile,
  toActionError,
} from '~/lib/server/ask-mu-profile';
import { askModel, readWithModel } from '~/lib/server/model-service';

import {
  AddSchema,
  BUCKET,
  Caught,
  Part,
  PartState,
  PathSchema,
  ReadResult,
  ReadSchema,
  SourceIdSchema,
  languageOf,
} from '../knowledge.schema';

type Extracted = {
  pages: number;
  parts: Part[];
  cut: boolean;
  caught: Caught | null;
};

const MAX_HTML = 2 * 1024 * 1024;

// The model service reads files; when it cannot, the page says so in its own words
function extract(path: string, body: BodyInit, contentType: string) {
  return readWithModel<Extracted>(path, body, contentType).catch(() => {
    throw new Error('ask_mu_reader_down');
  });
}
const FETCH_TIMEOUT_MS = 15_000;
const UNIVERSITY = new Set(['metrouni.edu.bd', 'www.metrouni.edu.bd']);
const TELEGRAM_POST = /^\/([A-Za-z][A-Za-z0-9_]{3,31})\/(\d{1,9})\/?$/;
// Vectors are made a few at a time, so a long PDF cannot crowd out the chat's own calls
const EMBED_AT_ONCE = 4;

async function requireAdmin() {
  if (!isAdmin(await loadAskMuProfile())) {
    throw new Error('ask_mu_not_allowed');
  }
}

function done() {
  revalidatePath(pathsConfig.app.adminKnowledge);
  revalidatePath(pathsConfig.app.review);
}

class Refused extends Error {
  constructor(readonly caught: Caught) {
    super(caught);
  }
}

/**
 * Only the university's site and public Telegram posts. Redirects are followed by hand,
 * so none can lead the server anywhere else (to its own network, say).
 */
async function fetchPage(raw: string) {
  let url = new URL(raw);

  for (let hop = 0; hop < 4; hop++) {
    const telegram =
      url.hostname === 't.me' && TELEGRAM_POST.exec(url.pathname);

    if (
      url.protocol !== 'https:' ||
      url.port ||
      url.username ||
      (!telegram && !UNIVERSITY.has(url.hostname))
    ) {
      throw new Refused('link');
    }

    // A post's own page is built by script; its embed page holds the text
    const target = telegram
      ? `https://t.me/${telegram[1]}/${telegram[2]}?embed=1&mode=tme`
      : url.toString();

    const response = await fetch(target, {
      redirect: 'manual',
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    }).catch(() => {
      throw new Refused('unreachable');
    });

    const location = response.headers.get('location');

    if (response.status >= 300 && response.status < 400 && location) {
      url = new URL(location, url);
      continue;
    }

    const html = response.ok ? await response.text() : '';

    if (
      !html ||
      html.length > MAX_HTML ||
      !response.headers.get('content-type')?.includes('text/html')
    ) {
      throw new Refused('unreachable');
    }

    return telegram
      ? {
          html,
          kind: 'telegram' as const,
          url: `https://t.me/${telegram[1]}/${telegram[2]}`,
          name: `t.me/${telegram[1]}/${telegram[2]}`,
        }
      : {
          html,
          kind: 'page' as const,
          url: url.toString(),
          name: `${url.hostname}${url.pathname}`
            .replace(/\/$/, '')
            .slice(0, 300),
        };
  }

  throw new Refused('unreachable');
}

export const readKnowledgeAction = authActionClient
  .inputSchema(ReadSchema)
  .action(
    async ({ parsedInput: input, ctx: { user } }): Promise<ReadResult> => {
      await requireAdmin();

      let found: Extracted;
      let source: Extract<ReadResult, { caught: null }>['source'];

      if (input.kind === 'pdf') {
        if (!input.path.startsWith(`${user.id}/`)) {
          throw new Error('ask_mu_invalid_input');
        }

        const files = getSupabaseServerAdminClient().storage.from(BUCKET);
        const { data: file, error } = await files.download(input.path);

        if (error) {
          throw new Error('ask_mu_invalid_input');
        }

        found = await extract(
          '/extract/pdf',
          await file.arrayBuffer(),
          'application/pdf',
        );

        // Nothing will point at a file that could not be read
        if (found.caught) {
          await files.remove([input.path]);
        }

        source = { kind: 'pdf', name: input.name, url: null, path: input.path };
      } else if (input.kind === 'link') {
        try {
          const page = await fetchPage(input.url);

          found = await extract(
            '/extract/html',
            JSON.stringify({
              html: page.html,
              telegram: page.kind === 'telegram',
            }),
            'application/json',
          );
          source = {
            kind: page.kind,
            name: page.name,
            url: page.url,
            path: null,
          };
        } catch (error) {
          if (error instanceof Refused) {
            return { caught: error.caught };
          }

          throw error;
        }
      } else {
        // Pasted text is one part, as written
        found = {
          pages: 0,
          cut: false,
          caught: null,
          parts: [
            {
              title: input.title,
              body: input.body,
              page: null,
              lang: languageOf(`${input.title}\n${input.body}`),
            },
          ],
        };
        source = {
          kind: 'text',
          name: input.note || input.title,
          url: /^https:\/\/\S+$/.test(input.note) ? input.note : null,
          path: null,
        };
      }

      if (found.caught) {
        return { caught: found.caught };
      }

      if (!found.parts.length) {
        return { caught: 'empty' };
      }

      // What sending would do to each part, from the database's own matching
      const { data: states, error } = await getSupabaseServerClient().rpc(
        'ask_mu_knowledge_preview',
        { p_source: input.source ?? undefined, p_parts: found.parts },
      );

      if (error) {
        throw toActionError(error);
      }

      const byPart = new Map(
        states.filter((s) => s.ord !== null).map((s) => [s.ord, s.state]),
      );

      return {
        caught: null,
        source,
        pages: found.pages,
        cut: found.cut,
        parts: found.parts.map((part, index) => ({
          ...part,
          state: (byPart.get(index + 1) ?? 'new') as PartState,
        })),
        gone: states.filter((s) => s.state === 'gone').map((s) => s.title),
      };
    },
  );

// Same text and kind as content.py sends, so an uploaded row scores like a loaded one
async function embed({ title, body }: Part) {
  try {
    const { vector } = await askModel<{ vector: number[] }>('/embed', {
      text: `${title}\n${body}`,
      kind: 'passage',
    });

    return vector;
  } catch {
    return null;
  }
}

export const addKnowledgeAction = authActionClient
  .inputSchema(AddSchema)
  .action(async ({ parsedInput: input, ctx: { user } }) => {
    await requireAdmin();

    if (input.path && !input.path.startsWith(`${user.id}/`)) {
      throw new Error('ask_mu_invalid_input');
    }

    const vectors: (number[] | null)[] = [];

    for (let i = 0; i < input.parts.length; i += EMBED_AT_ONCE) {
      vectors.push(
        ...(await Promise.all(
          input.parts.slice(i, i + EMBED_AT_ONCE).map(embed),
        )),
      );
    }

    const { data, error } = await getSupabaseServerClient().rpc(
      'ask_mu_add_knowledge',
      {
        p_source: input.source ?? undefined,
        p_kind: input.kind,
        p_name: input.name,
        p_url: input.url ?? undefined,
        p_file_path: input.path ?? undefined,
        p_parts: input.parts.map((part, i) => ({
          ...part,
          vector: vectors[i],
        })),
      },
    );

    if (error) {
      throw toActionError(error);
    }

    const result = data as Record<
      'new' | 'changed' | 'same' | 'gone' | 'approved',
      number
    > & {
      old_file: string | null;
    };

    // The replaced PDF. The new version is in either way, so a stray file is only logged.
    if (result.old_file) {
      const { error: fileError } = await getSupabaseServerAdminClient()
        .storage.from(BUCKET)
        .remove([result.old_file]);

      if (fileError) {
        console.error({
          name: 'knowledge.version.file',
          error: fileError.message,
        });
      }
    }

    done();

    return {
      new: result.new,
      changed: result.changed,
      same: result.same,
      gone: result.gone,
      approved: result.approved,
      searchable: vectors.every(Boolean),
    };
  });

export const removeKnowledgeAction = authActionClient
  .inputSchema(SourceIdSchema)
  .action(async ({ parsedInput: { id } }) => {
    const { data: file, error } = await getSupabaseServerClient().rpc(
      'ask_mu_remove_knowledge',
      { p_source: id },
    );

    if (error) {
      throw toActionError(error);
    }

    if (file) {
      const { error: fileError } = await getSupabaseServerAdminClient()
        .storage.from(BUCKET)
        .remove([file]);

      if (fileError) {
        console.error({
          name: 'knowledge.remove.file',
          error: fileError.message,
        });
      }
    }

    done();
  });

// A PDF read and then not sent. Never one a source still points at.
export const discardUploadAction = authActionClient
  .inputSchema(PathSchema)
  .action(async ({ parsedInput: { path }, ctx: { user } }) => {
    await requireAdmin();

    if (!path.startsWith(`${user.id}/`)) {
      throw new Error('ask_mu_invalid_input');
    }

    const admin = getSupabaseServerAdminClient();
    const { count } = await admin
      .from('knowledge_sources')
      .select('id', { count: 'exact', head: true })
      .eq('file_path', path);

    if (count === 0) {
      await admin.storage.from(BUCKET).remove([path]);
    }
  });
