import { AppShell } from './_components/app-shell';

// Dynamic without a segment option: the root layout reads the request's CSP nonce, and
// Next.js renders a nonce page per request (its CSP guide)
function AppLayout({ children }: React.PropsWithChildren) {
  return <AppShell>{children}</AppShell>;
}

export default AppLayout;
