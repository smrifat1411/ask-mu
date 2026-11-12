import {
  Ban,
  BookOpen,
  Building2,
  Bus,
  Check,
  GraduationCap,
  Hourglass,
  ShieldCheck,
  Users,
  X,
} from 'lucide-react';
import { useTranslations } from 'next-intl';

import { Database } from '@kit/supabase/database';
import { cn } from '@kit/ui/utils';

import {
  BADGE_PENDING,
  BADGE_REJECTED,
  BADGE_SUCCESS,
  ICON,
} from '../../_components/ui';

type Role = Database['public']['Enums']['ask_mu_role'];
type Status = Database['public']['Enums']['ask_mu_profile_status'];

const ROLE_ICONS = {
  student: GraduationCap,
  class_rep: Users,
  teacher: BookOpen,
  staff: Building2,
  driver: Bus,
  admin: ShieldCheck,
} satisfies Record<Role, unknown>;

/** The role in a pill with its icon in a navy disc; red for the admin. */
export function RoleBadge({ role }: { role: Role }) {
  const t = useTranslations('askMu.roles');
  const Icon = ROLE_ICONS[role];

  return (
    <span
      className={
        'bg-brand-soft text-ink inline-flex min-h-7 items-center gap-1.5 rounded-full pr-3 pl-1 text-[13px] leading-[18px] font-semibold'
      }
      data-test={'role-badge'}
    >
      <span
        className={cn(
          'grid size-5 place-items-center rounded-full',
          role === 'admin' ? 'bg-stamp text-white' : 'bg-brand text-on-brand',
        )}
      >
        <Icon {...ICON} className={'size-3'} strokeWidth={2.25} />
      </span>

      {t(role)}
    </span>
  );
}

const STATUS = {
  approved: [BADGE_SUCCESS, Check],
  pending: [BADGE_PENDING, Hourglass],
  rejected: [BADGE_REJECTED, X],
  suspended: [BADGE_REJECTED, Ban],
} as const satisfies Record<Status, unknown>;

export function StatusBadge({ status }: { status: Status }) {
  const t = useTranslations('askMu.admin.statuses');
  const [className, Icon] = STATUS[status];

  return (
    <span className={className}>
      <Icon {...ICON} className={'size-3.5'} />
      {t(status)}
    </span>
  );
}
