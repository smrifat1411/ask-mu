'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';

import { authActionClient } from '@kit/next/safe-action';
import { getSupabaseServerAdminClient } from '@kit/supabase/server-admin-client';
import { getSupabaseServerClient } from '@kit/supabase/server-client';

import { DeletePersonalAccountSchema } from '../schema/delete-personal-account.schema';

export const deletePersonalAccountAction = authActionClient
  .inputSchema(DeletePersonalAccountSchema)
  .action(async ({ ctx: { user } }) => {
    const { error } =
      await getSupabaseServerAdminClient().auth.admin.deleteUser(user.id);

    if (error) {
      // No user id or email in logs (NFR-OPS-02)
      console.error({
        name: 'account.delete',
        status: error.status,
        message: error.message,
      });

      throw new Error('Could not delete account', { cause: error });
    }

    await getSupabaseServerClient().auth.signOut();

    revalidatePath('/', 'layout');
    redirect('/');
  });
