import { useCallback } from 'react';

import { useQuery, useQueryClient } from '@tanstack/react-query';

import { useSupabase } from '@kit/supabase/hooks/use-supabase';

import { accountKeys, fetchPersonalAccount } from '../shared';

export function usePersonalAccountData(userId: string) {
  const client = useSupabase();

  return useQuery({
    queryKey: accountKeys.data(userId),
    queryFn: () => fetchPersonalAccount(client, userId),
    enabled: !!userId,
    refetchOnWindowFocus: false,
    refetchOnMount: false,
  });
}

export function useRevalidatePersonalAccountDataQuery() {
  const queryClient = useQueryClient();

  return useCallback(
    (userId: string) =>
      queryClient.invalidateQueries({
        queryKey: accountKeys.data(userId),
      }),
    [queryClient],
  );
}
