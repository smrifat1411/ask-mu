'use server';

import { revalidatePath } from 'next/cache';

import { authActionClient } from '@kit/next/safe-action';
import { getSupabaseServerAdminClient } from '@kit/supabase/server-admin-client';
import { getSupabaseServerClient } from '@kit/supabase/server-client';

import pathsConfig from '~/config/paths.config';
import {
  canReviewContent,
  loadAskMuProfile,
  toActionError,
} from '~/lib/server/ask-mu-profile';
import { askModel } from '~/lib/server/model-service';

import {
  ContentKeySchema,
  EditContentSchema,
  NoticeIdSchema,
} from '../review.schema';

const FILE_PREFIX = `${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/notice_files/`;

// What the notice form uploads: the poster's user id, then a random name
const UPLOAD_PATH = /^[0-9a-f-]{36}\/[0-9a-f-]{36}\.(?:pdf|jpg|png|webp)$/;

function done() {
  revalidatePath(pathsConfig.app.review);
}

export const approveContentAction = authActionClient
  .inputSchema(ContentKeySchema)
  .action(async ({ parsedInput: { key } }) => {
    const { error } = await getSupabaseServerClient().rpc(
      'ask_mu_review_content',
      { p_key: key },
    );

    if (error) {
      throw toActionError(error);
    }

    done();
  });

export const rejectContentAction = authActionClient
  .inputSchema(ContentKeySchema)
  .action(async ({ parsedInput: { key } }) => {
    const { error } = await getSupabaseServerClient().rpc(
      'ask_mu_reject_content',
      { p_key: key },
    );

    if (error) {
      throw toActionError(error);
    }

    done();
  });

// Same text and kind as content.py sends, so an edited row scores like a loaded one
async function embed(title: string, body: string) {
  // A language left empty gets no vector
  if (!title) {
    return undefined;
  }

  try {
    const { vector } = await askModel<{ vector: number[] }>('/embed', {
      text: `${title}\n${body}`,
      kind: 'passage',
    });

    return JSON.stringify(vector);
  } catch {
    return undefined;
  }
}

export const editContentAction = authActionClient
  .inputSchema(EditContentSchema)
  .action(async ({ parsedInput: data }) => {
    // Before the model calls, so a person with no review right costs nothing
    if (!canReviewContent(await loadAskMuProfile())) {
      throw new Error('ask_mu_not_allowed');
    }

    const [vectorEn, vectorBn] = await Promise.all([
      embed(data.titleEn, data.bodyEn),
      embed(data.titleBn, data.bodyBn),
    ]);

    const { error } = await getSupabaseServerClient().rpc(
      'ask_mu_edit_content',
      {
        p_key: data.key,
        p_title_en: data.titleEn,
        p_title_bn: data.titleBn,
        p_body_en: data.bodyEn,
        p_body_bn: data.bodyBn,
        p_contact: data.contact,
        p_vector_en: vectorEn,
        p_vector_bn: vectorBn,
      },
    );

    if (error) {
      throw toActionError(error);
    }

    done();

    return {
      searchable:
        Boolean(vectorEn || !data.titleEn) &&
        Boolean(vectorBn || !data.titleBn),
    };
  });

export const verifyNoticeAction = authActionClient
  .inputSchema(NoticeIdSchema)
  .action(async ({ parsedInput: { id } }) => {
    const { error } = await getSupabaseServerClient().rpc(
      'ask_mu_verify_notice',
      { p_id: id },
    );

    if (error) {
      throw toActionError(error);
    }

    done();
    revalidatePath(pathsConfig.app.notices);
  });

export const rejectNoticeAction = authActionClient
  .inputSchema(NoticeIdSchema)
  .action(async ({ parsedInput: { id } }) => {
    const { data: fileUrl, error } = await getSupabaseServerClient().rpc(
      'ask_mu_reject_notice',
      { p_id: id },
    );

    if (error) {
      throw toActionError(error);
    }

    // The database only returns a file that is safe to remove. The poster's folder is not
    // the reviewer's, so storage policies would refuse the reviewer: the admin client does it.
    const path = fileUrl?.startsWith(FILE_PREFIX)
      ? fileUrl.slice(FILE_PREFIX.length)
      : null;

    if (path && UPLOAD_PATH.test(path)) {
      const { error: fileError } = await getSupabaseServerAdminClient()
        .storage.from('notice_files')
        .remove([path]);

      // The notice is gone either way. A stray file is harmless, so this is only logged.
      if (fileError) {
        console.error({ name: 'notice.reject.file', error: fileError.message });
      }
    }

    done();
    revalidatePath(pathsConfig.app.notices);
  });
