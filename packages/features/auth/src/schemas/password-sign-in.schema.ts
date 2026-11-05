import * as z from 'zod';

export const PasswordSignInSchema = z.object({
  email: z.email({ message: 'auth.errors.invalidEmail' }),
  password: z
    .string()
    .min(8, { message: 'auth.errors.minPasswordLength' })
    .max(99),
});
