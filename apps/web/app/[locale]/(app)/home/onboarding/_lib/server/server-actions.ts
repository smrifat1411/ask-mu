'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';

import { authActionClient } from '@kit/next/safe-action';
import { getSupabaseServerClient } from '@kit/supabase/server-client';

import pathsConfig from '~/config/paths.config';
import { toActionError } from '~/lib/server/ask-mu-profile';

import { OnboardingSchema } from '../onboarding.schema';

export const submitOnboardingAction = authActionClient
  .inputSchema(OnboardingSchema)
  .action(async ({ parsedInput: data }) => {
    const { error } = await getSupabaseServerClient().rpc(
      'ask_mu_submit_onboarding',
      {
        p_role: data.role,
        p_department: data.department,
        p_student_id: data.studentId,
        p_batch: data.batch,
        p_consent: data.consent,
      },
    );

    if (error) {
      throw toActionError(error);
    }

    revalidatePath('/', 'layout');
    redirect(pathsConfig.app.home);
  });
