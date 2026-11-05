import type { Provider } from '@supabase/supabase-js';

const authConfig = {
  providers: {
    // NFR-SEC-03: off in production, and on locally until Google sign-in is set up
    password: process.env.NEXT_PUBLIC_AUTH_PASSWORD === 'true',
    oAuth: ['google'] as Provider[],
  },
};

export default authConfig;
