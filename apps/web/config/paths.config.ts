import * as z from 'zod';

const PathsSchema = z.object({
  auth: z.object({
    signIn: z.string().min(1),
    callback: z.string().min(1),
  }),
  app: z.object({
    chat: z.string().min(1),
    notices: z.string().min(1),
    admission: z.string().min(1),
    services: z.string().min(1),
    directory: z.string().min(1),
    home: z.string().min(1),
    addNotice: z.string().min(1),
    onboarding: z.string().min(1),
    approvals: z.string().min(1),
    review: z.string().min(1),
    adminUsers: z.string().min(1),
    adminSources: z.string().min(1),
    adminQuestions: z.string().min(1),
    adminAudit: z.string().min(1),
    adminAppSettings: z.string().min(1),
    adminKnowledge: z.string().min(1),
    adminAnalytics: z.string().min(1),
    privacy: z.string().min(1),
    personalAccountSettings: z.string().min(1),
  }),
});

const pathsConfig = PathsSchema.parse({
  auth: {
    signIn: '/auth/sign-in',
    callback: '/auth/callback',
  },
  app: {
    chat: '/chat',
    notices: '/notices',
    admission: '/admission',
    services: '/services',
    directory: '/directory',
    home: '/home',
    addNotice: '/home/notices/new',
    onboarding: '/home/onboarding',
    approvals: '/home/approvals',
    review: '/home/review',
    adminUsers: '/home/admin/users',
    adminSources: '/home/admin/sources',
    adminQuestions: '/home/admin/questions',
    adminAudit: '/home/admin/audit',
    adminAppSettings: '/home/admin/app-settings',
    adminKnowledge: '/home/admin/knowledge',
    adminAnalytics: '/home/admin/analytics',
    privacy: '/privacy',
    personalAccountSettings: '/home/settings',
  },
} satisfies z.output<typeof PathsSchema>);

export default pathsConfig;
