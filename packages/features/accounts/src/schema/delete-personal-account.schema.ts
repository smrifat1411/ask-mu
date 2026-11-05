import * as z from 'zod';

// Typing a word stops a slip of the finger. The session already proves who is asking.
export const DELETE_CONFIRMATION_WORD = 'DELETE';

export const DeletePersonalAccountSchema = z.object({
  confirmation: z.literal(DELETE_CONFIRMATION_WORD),
});
