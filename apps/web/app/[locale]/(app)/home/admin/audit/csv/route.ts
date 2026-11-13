import { getSupabaseServerClient } from '@kit/supabase/server-client';

import { isAdmin, loadAskMuProfile } from '~/lib/server/ask-mu-profile';

import { AuditParamsSchema } from '../../_lib/admin.schema';
import { csvResponse } from '../../_lib/csv';

// ponytail: one file of the newest 5,000 matches; page by date if the log outgrows it
const MOST = 5000;

/** Every audit entry the filters match, newest first, as CSV. */
export async function GET(request: Request) {
  const profile = await loadAskMuProfile();

  if (!isAdmin(profile)) {
    return new Response(null, { status: 404 });
  }

  const { who, area, from, to } = AuditParamsSchema.parse(
    Object.fromEntries(new URL(request.url).searchParams),
  );

  const { data, error } = await getSupabaseServerClient().rpc(
    'ask_mu_audit_entries',
    { p_limit: MOST, p_actor: who, p_area: area, p_from: from, p_to: to },
  );

  if (error) {
    throw error;
  }

  const json = (value: unknown) =>
    value === null ? null : JSON.stringify(value);

  return csvResponse('ask-mu-audit-log.csv', [
    [
      'time',
      'name',
      'email',
      'action',
      'entity',
      'entity_id',
      'before',
      'after',
    ],
    ...data.map((entry) => [
      entry.created_at,
      entry.actor_email ? entry.actor_name : 'system',
      entry.actor_email,
      entry.action,
      entry.entity,
      entry.entity_id,
      json(entry.old_value),
      json(entry.new_value),
    ]),
  ]);
}
