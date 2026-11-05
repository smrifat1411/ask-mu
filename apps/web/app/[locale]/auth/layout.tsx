import { AuthFrame } from '~/components/auth-frame';

function AuthLayout({ children }: React.PropsWithChildren) {
  return <AuthFrame>{children}</AuthFrame>;
}

export default AuthLayout;
