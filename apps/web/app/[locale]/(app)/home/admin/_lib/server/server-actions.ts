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
import { askModel } from '~/lib/server/model-service';

import { expandShortForms } from '../../../../chat/_lib/short-forms';
import {
  AddSourceSchema,
  AutoApproveSchema,
  CreateUserSchema,
  IdSchema,
  MonitorSchema,
  QuestionSourceSchema,
  ReportStatusSchema,
  SetPasswordSchema,
  SourceTestSchema,
  TeachSchema,
  UpdateSourceSchema,
  UpdateUserSchema,
} from '../admin.schema';

import { randomInt } from 'node:crypto';

// The suggestions at the top of the Teach sheet: content search with no topic
const SUGGESTED = 3;

const QUESTION_TABLES = {
  unanswered: 'chat_unanswered',
  report: 'chat_reports',
  log: 'chat_questions',
} as const;

/**
 * A stored question, read as the admin (RLS lets only an admin read these), so the text
 * taught is always the masked one the server saved, never what a browser sends.
 */
async function storedQuestion({
  source,
  id,
}: {
  source: keyof typeof QUESTION_TABLES;
  id: string;
}) {
  const { data, error } = await getSupabaseServerClient()
    .from(QUESTION_TABLES[source])
    .select('message')
    .eq('id', id)
    .maybeSingle();

  if (error || !data) {
    throw new Error('ask_mu_invalid_input');
  }

  return data.message;
}

// As the chat embeds a new question for the taught lookup: as typed, short forms written out
async function embedQuestion(question: string) {
  const { vector } = await askModel<{ vector: number[] }>('/embed', {
    text: expandShortForms(question),
    kind: 'query',
  }).catch(() => {
    throw new Error('ask_mu_model_down');
  });

  return JSON.stringify(vector);
}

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

// Collector controls (Batch 23): each is a request the collector or monitor picks up
export const requestFetchAction = authActionClient
  .inputSchema(IdSchema)
  .action(async ({ parsedInput: data }) => {
    const { error } = await getSupabaseServerClient().rpc(
      'ask_mu_request_fetch',
      { p_source: data.id },
    );

    if (error) {
      throw toActionError(error);
    }

    revalidatePath(pathsConfig.app.adminSources);
  });

// The functions take null (no label, any department, no interval); the generated types
// do not say so, since Postgres function arguments carry no NOT NULL
const nullable = <T>(value: T | null) => value as T;

export const updateSourceAction = authActionClient
  .inputSchema(UpdateSourceSchema)
  .action(async ({ parsedInput: data }) => {
    const { error } = await getSupabaseServerClient().rpc(
      'ask_mu_update_source',
      {
        p_source: data.id,
        p_name: data.name,
        p_trust: nullable(data.trust),
        p_department: nullable(data.department),
        p_kinds: data.kinds,
        p_every_minutes: nullable(data.every),
        p_delay_seconds: data.delay,
        p_pages_per_run: data.pages,
        p_active: data.active,
      },
    );

    if (error) {
      throw toActionError(error);
    }

    revalidatePath(pathsConfig.app.adminSources);
  });

// Sources from configuration (Batch 24): a test first, read by a collector, then Save
export const requestSourceTestAction = authActionClient
  .inputSchema(SourceTestSchema)
  .action(async ({ parsedInput: data }) => {
    const { data: id, error } = await getSupabaseServerClient().rpc(
      'ask_mu_request_source_test',
      {
        p_kind: data.kind,
        p_address: data.address,
        p_reader: data.reader,
        p_selectors: data.selectors,
      },
    );

    if (error) {
      throw toActionError(error);
    }

    return { id };
  });

export const sourceTestAction = authActionClient
  .inputSchema(IdSchema)
  .action(async ({ parsedInput: data }) => {
    const { data: test, error } = await getSupabaseServerClient()
      .rpc('ask_mu_source_test', { p_test: data.id })
      .maybeSingle();

    if (error || !test) {
      throw toActionError(error ?? { message: 'ask_mu_invalid_input' });
    }

    return test;
  });

export const addSourceAction = authActionClient
  .inputSchema(AddSourceSchema)
  .action(async ({ parsedInput: data }) => {
    const { error } = await getSupabaseServerClient().rpc('ask_mu_add_source', {
      p_test: data.test,
      p_name: data.name,
      p_trust: data.trust,
      p_department: nullable(data.department),
      p_kinds: data.kinds,
      p_every_minutes: nullable(data.every),
    });

    if (error) {
      throw toActionError(error);
    }

    revalidatePath(pathsConfig.app.adminSources);
  });

export const archiveSourceAction = authActionClient
  .inputSchema(IdSchema)
  .action(async ({ parsedInput: data }) => {
    const { error } = await getSupabaseServerClient().rpc(
      'ask_mu_archive_source',
      { p_source: data.id },
    );

    if (error) {
      throw toActionError(error);
    }

    revalidatePath(pathsConfig.app.adminSources);
  });

export const restoreSourceAction = authActionClient
  .inputSchema(IdSchema)
  .action(async ({ parsedInput: data }) => {
    const { error } = await getSupabaseServerClient().rpc(
      'ask_mu_restore_source',
      { p_source: data.id },
    );

    if (error) {
      throw toActionError(error);
    }

    revalidatePath(pathsConfig.app.adminSources);
  });

export const setMonitorAction = authActionClient
  .inputSchema(MonitorSchema)
  .action(async ({ parsedInput: data }) => {
    const { error } = await getSupabaseServerClient().rpc(
      'ask_mu_set_monitor',
      {
        p_every_minutes: data.every,
        p_alert_after: data.after,
        p_backup_hours: data.backup,
      },
    );

    if (error) {
      throw toActionError(error);
    }

    revalidatePath(pathsConfig.app.adminSources);
  });

export const requestTestAlertAction = authActionClient.action(async () => {
  const { error } = await getSupabaseServerClient().rpc(
    'ask_mu_request_test_alert',
  );

  if (error) {
    throw toActionError(error);
  }

  revalidatePath(pathsConfig.app.adminSources);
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

/**
 * The Teach sheet's rows: suggested first, then every approved row. With the model service
 * down there are no suggestions, and the admin can still search or dismiss.
 */
export const teachOptionsAction = authActionClient
  .inputSchema(QuestionSourceSchema)
  .action(async ({ parsedInput: data }) => {
    if (!isAdmin(await loadAskMuProfile())) {
      throw new Error('ask_mu_not_allowed');
    }

    const question = await storedQuestion(data);
    const vector = await embedQuestion(question).catch(() => null);

    const [suggested, rows] = await Promise.all([
      vector
        ? getSupabaseServerAdminClient().rpc('ask_mu_search_content', {
            p_vector: vector,
            p_limit: SUGGESTED,
            p_query: question,
          })
        : { data: [], error: null },
      getSupabaseServerClient()
        .from('content')
        .select('key, title_en, title_bn')
        .not('last_reviewed_at', 'is', null)
        .not('key', 'is', null)
        .order('title_en'),
    ]);

    if (suggested.error || rows.error) {
      throw new Error('ask_mu_unknown');
    }

    return {
      suggested: suggested.data.map(({ key }) => key),
      rows: rows.data as {
        key: string;
        title_en: string | null;
        title_bn: string | null;
      }[],
    };
  });

export const teachAction = authActionClient
  .inputSchema(TeachSchema)
  .action(async ({ parsedInput: data }) => {
    const question = await storedQuestion(data);

    const { error } = await getSupabaseServerClient().rpc('ask_mu_teach', {
      p_source: data.source,
      p_id: data.id,
      p_content_key: data.contentKey,
      p_vector: await embedQuestion(question),
    });

    if (error) {
      throw toActionError(error);
    }

    revalidatePath(pathsConfig.app.adminQuestions);
  });

export const untaughtAction = authActionClient
  .inputSchema(IdSchema)
  .action(async ({ parsedInput: data }) => {
    const { error } = await getSupabaseServerClient().rpc('ask_mu_untaught', {
      p_id: data.id,
    });

    if (error) {
      throw toActionError(error);
    }

    revalidatePath(pathsConfig.app.adminQuestions);
  });

// "Not a university question": an unanswered one is labelled out of scope, a report closed
export const dismissQuestionAction = authActionClient
  .inputSchema(QuestionSourceSchema)
  .action(async ({ parsedInput: data }) => {
    const client = getSupabaseServerClient();
    const { error } =
      data.source === 'unanswered'
        ? await client.rpc('ask_mu_dismiss_unanswered', { p_id: data.id })
        : data.source === 'report'
          ? await client.rpc('ask_mu_set_report_status', {
              p_id: data.id,
              p_status: 'dismissed',
            })
          : { error: new Error('ask_mu_invalid_input') };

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
