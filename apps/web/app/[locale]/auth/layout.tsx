import { AppShell } from '../(app)/_components/app-shell';

// Sign in is a screen of the app, under the Account tab
function AuthLayout({ children }: React.PropsWithChildren) {
  return <AppShell>{children}</AppShell>;
}

export default AuthLayout;
