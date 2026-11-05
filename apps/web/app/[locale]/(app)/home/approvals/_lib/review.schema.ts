import * as z from 'zod';

export const ReviewSchema = z.object({
  accountId: z.uuid(),
  approve: z.boolean(),
});
