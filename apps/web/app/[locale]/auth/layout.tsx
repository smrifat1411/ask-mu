import { ReactQueryProvider } from '~/components/react-query-provider';

import { AppShell } from '../(app)/_components/app-shell';

// Sign in is a screen of the app, under the Account tab. Its forms run on React Query.
function AuthLayout({ children }: React.PropsWithChildren) {
  return (
    <AppShell>
      <ReactQueryProvider>{children}</ReactQueryProvider>
    </AppShell>
  );
}

export default AuthLayout;
