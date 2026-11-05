'use server';

import { revalidatePath } from 'next/cache';

import { authActionClient } from '@kit/next/safe-action';
import { getSupabaseServerClient } from '@kit/supabase/server-client';

import pathsConfig from '~/config/paths.config';
import { toActionError } from '~/lib/server/ask-mu-profile';

import { ReviewSchema } from '../review.schema';

export const reviewProfileAction = authActionClient
  .inputSchema(ReviewSchema)
  .action(async ({ parsedInput: data }) => {
    const { error } = await getSupabaseServerClient().rpc(
      'ask_mu_review_profile',
      { p_account_id: data.accountId, p_approve: data.approve },
    );

    if (error) {
      throw toActionError(error);
    }

    revalidatePath(pathsConfig.app.approvals);
  });
