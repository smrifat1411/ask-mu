'use server';

import { revalidatePath } from 'next/cache';

import { authActionClient } from '@kit/next/safe-action';
import { getSupabaseServerAdminClient } from '@kit/supabase/server-admin-client';
import { getSupabaseServerClient } from '@kit/supabase/server-client';

import authConfig from '~/config/auth.config';
import pathsConfig from '~/config/paths.config';
import {
  isAdmin,
  loadAskMuProfile,
  toActionError,
} from '~/lib/server/ask-mu-profile';

import {
  AssignTopicSchema,
  AutoApproveSchema,
  CreateUserSchema,
  ReportStatusSchema,
  SetPasswordSchema,
  UpdateUserSchema,
} from '../admin.schema';

import { randomInt } from 'node:crypto';

// Each function checks admin itself, so these only pass the values on
export const setAutoApproveAction = authActionClient
  .inputSchema(AutoApproveSchema)
  .action(async ({ parsedInput: data }) => {
    const { error } = await getSupabaseServerClient().rpc(
      'ask_mu_set_auto_approve',
      { p_on: data.on },
    );

    if (error) {
      throw toActionError(error);
    }

    revalidatePath(pathsConfig.app.adminAppSettings);
  });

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

/**
 * The kit's admin actions on sign-in (create a user, reset a password), the kit's way: the
 * server checks admin, then the secret key reaches the auth admin API. With no mail
 * server, the new password comes back to show once instead of going out by email.
 */
async function requirePasswordAdmin() {
  if (!authConfig.providers.password || !isAdmin(await loadAskMuProfile())) {
    throw new Error('ask_mu_not_allowed');
  }
}

// Handed over by hand, so no characters that look alike (0 O o, 1 l I): 16 of these 56,
// about 92 bits. randomInt has no modulo bias.
const ALPHABET = 'abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function newPassword() {
  return Array.from(
    { length: 16 },
    () => ALPHABET[randomInt(ALPHABET.length)],
  ).join('');
}

function authError(name: string, error: { status?: number; code?: string }) {
  // No email or id in logs (NFR-OPS-02)
  console.error({ name, status: error.status, code: error.code });

  return new Error('ask_mu_unknown');
}

export const createUserAction = authActionClient
  .inputSchema(CreateUserSchema)
  .action(async ({ parsedInput: { email }, ctx: { user } }) => {
    await requirePasswordAdmin();

    const password = newPassword();
    const admin = getSupabaseServerAdminClient();
    const { data, error } = await admin.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
    });

    if (error) {
      throw error.code === 'email_exists' ||
        error.code === 'user_already_exists'
        ? new Error('ask_mu_email_taken')
        : authError('admin.create_user', error);
    }

    await audit(user.id, 'auth.create_user', data.user.id, { email });
    revalidatePath(pathsConfig.app.adminUsers);

    return { email, password };
  });

export const setPasswordAction = authActionClient
  .inputSchema(SetPasswordSchema)
  .action(async ({ parsedInput: { accountId }, ctx: { user } }) => {
    await requirePasswordAdmin();

    // Your own password is changed in Settings, with the current one
    if (accountId === user.id) {
      throw new Error('ask_mu_not_allowed');
    }

    const password = newPassword();
    const { error } =
      await getSupabaseServerAdminClient().auth.admin.updateUserById(
        accountId,
        { password },
      );

    if (error) {
      throw authError('admin.set_password', error);
    }

    await audit(user.id, 'auth.set_password', accountId, null);

    return { password };
  });

// Never the password: who, what and whose account
async function audit(
  actor: string,
  action: string,
  accountId: string,
  value: { email: string } | null,
) {
  const { error } = await getSupabaseServerAdminClient()
    .from('audit_log')
    .insert({
      actor,
      action,
      entity: 'auth.users',
      entity_id: accountId,
      new_value: value,
    });

  if (error) {
    throw toActionError(error);
  }
}
