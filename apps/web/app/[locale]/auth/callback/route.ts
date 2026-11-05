import { redirect } from 'next/navigation';
import type { NextRequest } from 'next/server';

import { exchangeCodeForSession } from '@kit/supabase/auth';
import { getSupabaseServerClient } from '@kit/supabase/server-client';

import pathsConfig from '~/config/paths.config';

export async function GET(request: NextRequest) {
  const nextPath = await exchangeCodeForSession(
    getSupabaseServerClient(),
    request,
    pathsConfig.app.home,
  );

  return redirect(nextPath);
}
