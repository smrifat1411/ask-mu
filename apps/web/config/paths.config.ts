import * as z from 'zod';

const PathsSchema = z.object({
  auth: z.object({
    signIn: z.string().min(1),
    signUp: z.string().min(1),
    verifyMfa: z.string().min(1),
    callback: z.string().min(1),
    passwordReset: z.string().min(1),
    passwordUpdate: z.string().min(1),
  }),
  app: z.object({
    notices: z.string().min(1),
    home: z.string().min(1),
    addNotice: z.string().min(1),
    onboarding: z.string().min(1),
    approvals: z.string().min(1),
    personalAccountSettings: z.string().min(1),
  }),
});

const pathsConfig = PathsSchema.parse({
  auth: {
    signIn: '/auth/sign-in',
    signUp: '/auth/sign-up',
    verifyMfa: '/auth/verify',
    callback: '/auth/callback',
    passwordReset: '/auth/password-reset',
    passwordUpdate: '/update-password',
  },
  app: {
    notices: '/notices',
    home: '/home',
    addNotice: '/home/notices/new',
    onboarding: '/home/onboarding',
    approvals: '/home/approvals',
    personalAccountSettings: '/home/settings',
  },
} satisfies z.output<typeof PathsSchema>);

export default pathsConfig;
