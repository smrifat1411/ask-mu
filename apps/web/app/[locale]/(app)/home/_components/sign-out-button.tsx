'use client';

import { useSignOut } from '@kit/supabase/hooks/use-sign-out';

/** Signs out where it stands: a row on Account, an icon in the onboarding bar. */
export function SignOutButton({
  children,
  ...props
}: React.ComponentProps<'button'>) {
  const signOut = useSignOut();

  return (
    <button
      data-test={'sign-out'}
      disabled={signOut.isPending}
      onClick={() => signOut.mutate()}
      type={'button'}
      {...props}
    >
      {children}
    </button>
  );
}
