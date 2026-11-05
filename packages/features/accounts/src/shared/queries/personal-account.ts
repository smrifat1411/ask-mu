import type { SupabaseClient } from '@supabase/supabase-js';

import type { Database, Tables } from '@kit/supabase/database';

export type PersonalAccountData = Pick<
  Tables<'accounts'>,
  'id' | 'name' | 'picture_url'
>;

export async function fetchPersonalAccount(
  client: SupabaseClient<Database>,
  userId: string,
): Promise<PersonalAccountData | null> {
  if (!userId) {
    return null;
  }

  const response = await client
    .from('accounts')
    .select('id, name, picture_url')
    .eq('id', userId)
    .single();

  if (response.error) {
    throw response.error;
  }

  return response.data;
}
