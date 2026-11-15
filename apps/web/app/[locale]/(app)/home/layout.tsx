import { AuthProvider } from '~/components/auth-provider';
import { ReactQueryProvider } from '~/components/react-query-provider';

/**
 * Only signed-in screens use the browser's Supabase client (the sign-out listener, the
 * forms that upload) and React Query, so they load here and not on the public pages.
 * Next.js: "render providers as deep as possible in the tree".
 */
function HomeLayout({ children }: React.PropsWithChildren) {
  return (
    <ReactQueryProvider>
      <AuthProvider>{children}</AuthProvider>
    </ReactQueryProvider>
  );
}

export default HomeLayout;
