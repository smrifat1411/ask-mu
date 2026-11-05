'use client';

import { useAuthChangeListener } from '@kit/supabase/hooks/use-auth-change-listener';

export function AuthProvider(props: React.PropsWithChildren) {
  useAuthChangeListener();

  return props.children;
}
