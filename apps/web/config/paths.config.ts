// Fixed strings, so nothing checks them at runtime: client screens import this, and a
// schema here put zod (113 KB) on every page
const pathsConfig = {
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
    adminSourcesNew: '/home/admin/sources/new',
    adminQuestions: '/home/admin/questions',
    adminAudit: '/home/admin/audit',
    adminAppSettings: '/home/admin/app-settings',
    adminKnowledge: '/home/admin/knowledge',
    adminAnalytics: '/home/admin/analytics',
    privacy: '/privacy',
    personalAccountSettings: '/home/settings',
  },
} as const;

export default pathsConfig;
