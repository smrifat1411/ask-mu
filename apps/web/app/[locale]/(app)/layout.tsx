import { AppShell } from './_components/app-shell';

export const dynamic = 'force-dynamic';

function AppLayout({ children }: React.PropsWithChildren) {
  return <AppShell>{children}</AppShell>;
}

export default AppLayout;
