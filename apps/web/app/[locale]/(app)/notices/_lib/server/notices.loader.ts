import 'server-only';
import { cache } from 'react';

import * as z from 'zod';

import { getSupabaseServerClient } from '@kit/supabase/server-client';

import { NoticeFilters, PAGE_SIZE, searchPatterns } from '../notice-filters';

const LIST_COLUMNS =
  'id, title, body, published_at, category, department, batch, trust, attachment_url';

const OUT_OF_RANGE = 'PGRST103';

// Cached per request: on a laptop the list and the notice beside it read the same page.
// The key is the filters object, so pass the same one to both.
export const loadNotices = cache(async (filters: NoticeFilters) => {
  const offset = (filters.page - 1) * PAGE_SIZE;

  let query = getSupabaseServerClient()
    .from('notices')
    .select(LIST_COLUMNS, { count: 'exact' })
    .order('published_at', { ascending: false, nullsFirst: false })
    .order('id')
    .range(offset, offset + PAGE_SIZE - 1);

  for (const pattern of searchPatterns(filters.q)) {
    query = query.ilike('search_text', pattern);
  }

  if (filters.category) {
    query = query.eq('category', filters.category);
  }

  // A notice with no department or batch is for everyone, so it stays in every view.
  // Both values passed validation, so they are safe inside the filter string.
  if (filters.department) {
    query = query.or(`department.eq.${filters.department},department.is.null`);
  }

  if (filters.batch) {
    query = query.or(`batch.eq.${filters.batch},batch.is.null`);
  }

  // Days start and end on the university's clock
  if (filters.from) {
    query = query.gte('published_at', `${filters.from}T00:00:00+06:00`);
  }

  if (filters.to) {
    query = query.lte('published_at', `${filters.to}T23:59:59.999+06:00`);
  }

  const { data, count, error } = await query;

  // A hand-edited page number past the end is an empty page, not a crash
  if (error?.code === OUT_OF_RANGE) {
    return { notices: [], total: 0 };
  }

  if (error) {
    throw error;
  }

  return { notices: data, total: count ?? 0 };
});

export type NoticeListItem = Awaited<
  ReturnType<typeof loadNotices>
>['notices'][number];

export const loadNotice = cache(async (id: string) => {
  if (!z.uuid().safeParse(id).success) {
    return null;
  }

  const { data, error } = await getSupabaseServerClient()
    .from('notices')
    .select(`${LIST_COLUMNS}, original_url, created_by_role, created_at`)
    .eq('id', id)
    .maybeSingle();

  if (error) {
    throw error;
  }

  return data;
});

// For the nav dot. Like the note below, it must never break the page around it.
export async function loadNewestNoticeDate() {
  const { data, error } = await getSupabaseServerClient()
    .from('notices')
    .select('published_at')
    .not('published_at', 'is', null)
    .order('published_at', { ascending: false })
    .limit(1)
    .maybeSingle();

  if (error) {
    console.error('Could not load the newest notice date', error.message);
  }

  return data?.published_at ?? null;
}

// A note about the feed must never be the thing that breaks the feed (FR-NTC-12)
export async function loadSourcesBehind() {
  const { data, error } = await getSupabaseServerClient().rpc(
    'ask_mu_sources_behind',
  );

  if (error) {
    console.error('Could not load source status', error.message);

    return [];
  }

  return data;
}

export async function loadNoticeSources(id: string) {
  const { data, error } = await getSupabaseServerClient().rpc(
    'ask_mu_notice_sources',
    { p_notice_id: id },
  );

  if (error) {
    throw error;
  }

  return data;
}

export type NoticeDetail = NonNullable<Awaited<ReturnType<typeof loadNotice>>>;
