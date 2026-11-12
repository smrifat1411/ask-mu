import * as z from 'zod';

// At least the kit's 8; bcrypt reads only the first 72 bytes
export const PASSWORD_MIN = 8;
export const PASSWORD_MAX = 72;

export const ChangePasswordSchema = z.object({
  current: z.string().min(1).max(PASSWORD_MAX),
  password: z.string().min(PASSWORD_MIN).max(PASSWORD_MAX),
});
