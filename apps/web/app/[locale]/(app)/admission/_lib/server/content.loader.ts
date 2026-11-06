import 'server-only';
import { getSupabaseServerAdminClient } from '@kit/supabase/server-admin-client';
import { getSupabaseServerClient } from '@kit/supabase/server-client';

import { Database } from '~/lib/database.types';

import { DIRECTORY_PAGE_SIZE } from '../content-params';

// Named because the column grants on content refuse select('*')
const COLUMNS =
  'key, topic, title_en, title_bn, body_en, body_bn, office, contact, source_url, needs_review, last_reviewed_at';

const OUT_OF_RANGE = 'PGRST103';
const SEARCH_LIMIT = 50;

// RLS lets staff read drafts, and these screens must not show a draft to anyone
function approved(kind: Database['public']['Enums']['ask_mu_content_kind']) {
  return getSupabaseServerClient()
    .from('content')
    .select(COLUMNS, { count: 'exact' })
    .eq('kind', kind)
    .not('last_reviewed_at', 'is', null);
}

export async function loadContent(kind: 'admission' | 'service') {
  // Office first, so the rows of one office sit together inside a topic. No office
  // means a general row, which reads better before the office-specific ones.
  const { data, error } = await approved(kind)
    .order('office', { nullsFirst: true })
    .order('title_en');

  if (error) {
    throw error;
  }

  return data;
}

export type ContentItem = Awaited<ReturnType<typeof loadContent>>[number];

export async function loadDirectory(page: number) {
  const offset = (page - 1) * DIRECTORY_PAGE_SIZE;

  const { data, count, error } = await approved('directory')
    .order('office', { nullsFirst: false })
    .order('title_en')
    .order('key')
    .range(offset, offset + DIRECTORY_PAGE_SIZE - 1);

  // A hand-edited page number past the end is an empty page, not a crash
  if (error?.code === OUT_OF_RANGE) {
    return { entries: [], total: 0 };
  }

  if (error) {
    throw error;
  }

  return { entries: data, total: count ?? 0 };
}

// The search function is granted to the service role only, because chat passes it
// whole messages. It returns approved rows and no vectors.
export async function searchDirectory(query: string) {
  const { data, error } = await getSupabaseServerAdminClient().rpc(
    'ask_mu_search_directory',
    { p_query: query, p_limit: SEARCH_LIMIT },
  );

  if (error) {
    throw error;
  }

  return data;
}
