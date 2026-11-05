'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';

import { authActionClient } from '@kit/next/safe-action';
import { getSupabaseServerClient } from '@kit/supabase/server-client';

import pathsConfig from '~/config/paths.config';
import { toActionError } from '~/lib/server/ask-mu-profile';

import { NoticeSchema } from '../notice.schema';

export const addNoticeAction = authActionClient
  .inputSchema(NoticeSchema)
  .action(async ({ parsedInput: data }) => {
    const { data: id, error } = await getSupabaseServerClient().rpc(
      'ask_mu_add_notice',
      {
        p_title: data.title,
        p_category: data.category,
        p_channel: data.channel,
        p_published_on: data.publishedOn,
        p_body: data.body,
        p_department: data.department || undefined,
        p_batch: data.batch,
        p_original_url: data.originalUrl,
        p_attachment_url: data.attachmentUrl,
      },
    );

    if (error) {
      throw toActionError(error);
    }

    revalidatePath(pathsConfig.app.notices);
    redirect(`${pathsConfig.app.notices}/${id}`);
  });
