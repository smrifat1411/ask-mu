'use server';

import { revalidatePath } from 'next/cache';

import { authActionClient } from '@kit/next/safe-action';
import { getSupabaseServerClient } from '@kit/supabase/server-client';

import pathsConfig from '~/config/paths.config';
import { toActionError } from '~/lib/server/ask-mu-profile';

import {
  AssignTopicSchema,
  ReportStatusSchema,
  UpdateUserSchema,
} from '../admin.schema';

// Each function checks admin itself, so these only pass the values on
export const updateUserAction = authActionClient
  .inputSchema(UpdateUserSchema)
  .action(async ({ parsedInput: data }) => {
    const { error } = await getSupabaseServerClient().rpc(
      'ask_mu_admin_update_profile',
      {
        p_account_id: data.accountId,
        p_role: data.role,
        p_status: data.status,
        p_office: data.office,
      },
    );

    if (error) {
      throw toActionError(error);
    }

    revalidatePath(pathsConfig.app.adminUsers);
  });

export const assignTopicAction = authActionClient
  .inputSchema(AssignTopicSchema)
  .action(async ({ parsedInput: data }) => {
    const { error } = await getSupabaseServerClient().rpc(
      'ask_mu_assign_unanswered',
      // null clears the topic, and the generated type has no null for a text argument
      { p_id: data.id, p_topic: data.topic as string },
    );

    if (error) {
      throw toActionError(error);
    }

    revalidatePath(pathsConfig.app.adminQuestions);
  });

export const setReportStatusAction = authActionClient
  .inputSchema(ReportStatusSchema)
  .action(async ({ parsedInput: data }) => {
    const { error } = await getSupabaseServerClient().rpc(
      'ask_mu_set_report_status',
      { p_id: data.id, p_status: data.status },
    );

    if (error) {
      throw toActionError(error);
    }

    revalidatePath(pathsConfig.app.adminQuestions);
  });
