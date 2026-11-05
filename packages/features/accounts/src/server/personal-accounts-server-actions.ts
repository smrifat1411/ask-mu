'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';

import { authActionClient } from '@kit/next/safe-action';
import { getLogger } from '@kit/shared/logger';
import { getSupabaseServerAdminClient } from '@kit/supabase/server-admin-client';
import { getSupabaseServerClient } from '@kit/supabase/server-client';

import { DeletePersonalAccountSchema } from '../schema/delete-personal-account.schema';

export const deletePersonalAccountAction = authActionClient
  .inputSchema(DeletePersonalAccountSchema)
  .action(async ({ ctx: { user } }) => {
    const logger = await getLogger();
    const ctx = { name: 'account.delete', userId: user.id };

    logger.info(ctx, 'Deleting account');

    const { error } = await getSupabaseServerAdminClient().auth.admin.deleteUser(
      user.id,
    );

    if (error) {
      logger.error({ ...ctx, error }, 'Could not delete account');

      throw new Error('Could not delete account', { cause: error });
    }

    await getSupabaseServerClient().auth.signOut();

    logger.info(ctx, 'Account deleted');

    revalidatePath('/', 'layout');
    redirect('/');
  });
