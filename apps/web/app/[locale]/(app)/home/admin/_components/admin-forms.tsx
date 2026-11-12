'use client';

import { useId, useState } from 'react';

import { ChevronRight } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useAction } from 'next-safe-action/hooks';

import { toast } from '@kit/ui/sonner';
import { cn } from '@kit/ui/utils';

import { Sheet } from '../../../_components/sheet';
import {
  BUTTON_PRIMARY,
  Field,
  ICON,
  INITIALS,
  INPUT,
  ROW_LINK,
  ROW_SUB,
  ROW_TITLE,
} from '../../../_components/ui';
import {
  ADMIN_STATUSES,
  REPORT_STATUSES,
  ROLES,
  TOPICS,
} from '../_lib/admin.schema';
import {
  assignTopicAction,
  setReportStatusAction,
  updateUserAction,
} from '../_lib/server/server-actions';

function useFeedback(onSaved?: () => void) {
  const t = useTranslations('askMu');

  return {
    onError: ({ error }: { error: { serverError?: string } }) => {
      toast.error(t(`errors.${error.serverError ?? 'ask_mu_unknown'}`));
    },
    onSuccess: () => {
      toast.success(t('admin.saved'));
      onSaved?.();
    },
  };
}

type Role = (typeof ROLES)[number];

type User = {
  account_id: string;
  name: string;
  role: Role;
  status: string;
  office: string | null;
};

/** A person's row; it opens a sheet to change their role, status and office. */
export function UserRow({
  user,
  offices,
  initials,
  sub,
  badge,
}: {
  user: User;
  offices: string[];
  initials: string;
  sub: string;
  badge: React.ReactNode;
}) {
  const t = useTranslations('askMu');
  const [open, setOpen] = useState(false);

  return (
    <>
      <button
        aria-haspopup={'dialog'}
        className={cn(ROW_LINK, 'w-full text-left')}
        data-test={'user-open'}
        onClick={() => setOpen(true)}
        type={'button'}
      >
        <span aria-hidden className={INITIALS}>
          {initials}
        </span>

        <span className={'min-w-0 flex-1'}>
          <span className={cn(ROW_TITLE, 'block')}>{user.name}</span>
          <span className={cn(ROW_SUB, 'block')}>{sub}</span>
        </span>

        {badge}

        <ChevronRight {...ICON} className={'text-ink-muted size-4 shrink-0'} />
      </button>

      <Sheet
        closeLabel={t('review.cancel')}
        onClose={() => setOpen(false)}
        open={open}
        title={user.name}
      >
        <UserForm
          offices={offices}
          onSaved={() => setOpen(false)}
          user={user}
        />
      </Sheet>
    </>
  );
}

function UserForm({
  user,
  offices,
  onSaved,
}: {
  user: User;
  offices: string[];
  onSaved: () => void;
}) {
  const t = useTranslations('askMu');
  const id = useId();
  const [role, setRole] = useState<Role>(user.role);
  const { execute, isPending } = useAction(
    updateUserAction,
    useFeedback(onSaved),
  );

  // An office that no row names any more still shows, so saving does not drop it
  const officeChoices =
    user.office && !offices.includes(user.office)
      ? [user.office, ...offices]
      : offices;

  return (
    <form
      className={'flex flex-col gap-4'}
      data-test={'user-form'}
      onSubmit={(event) => {
        event.preventDefault();
        const form = new FormData(event.currentTarget);
        const status = String(form.get('status') ?? '');

        execute({
          accountId: user.account_id,
          role,
          status: ADMIN_STATUSES.find((item) => item === status),
          office: String(form.get('office') ?? ''),
        });
      }}
    >
      <Field id={`${id}-role`} label={t('profile.role')}>
        <select
          className={INPUT}
          data-test={'user-role'}
          id={`${id}-role`}
          onChange={(event) => setRole(event.target.value as Role)}
          value={role}
        >
          {ROLES.map((item) => (
            <option key={item} value={item}>
              {t(`roles.${item}`)}
            </option>
          ))}
        </select>
      </Field>

      <Field id={`${id}-status`} label={t('admin.status')}>
        <select
          className={INPUT}
          data-test={'user-status'}
          defaultValue={''}
          id={`${id}-status`}
          name={'status'}
        >
          <option value={''}>
            {t('admin.keepStatus', {
              status: t(`admin.statuses.${user.status}`),
            })}
          </option>
          {ADMIN_STATUSES.filter((item) => item !== user.status).map((item) => (
            <option key={item} value={item}>
              {t(`admin.statuses.${item}`)}
            </option>
          ))}
        </select>
      </Field>

      {role === 'staff' ? (
        <Field id={`${id}-office`} label={t('admin.office')}>
          <select
            className={INPUT}
            data-test={'user-office'}
            defaultValue={user.office ?? ''}
            id={`${id}-office`}
            name={'office'}
          >
            <option value={''}>{t('admin.noOffice')}</option>
            {officeChoices.map((office) => (
              <option key={office} value={office}>
                {office}
              </option>
            ))}
          </select>
        </Field>
      ) : null}

      <button
        className={BUTTON_PRIMARY}
        data-test={'user-save'}
        disabled={isPending}
        type={'submit'}
      >
        {t('admin.save')}
      </button>
    </form>
  );
}

export function TopicSelect({
  id,
  topic,
}: {
  id: string;
  topic: string | null;
}) {
  const t = useTranslations('askMu');
  const label = useId();
  const { execute, isPending } = useAction(assignTopicAction, useFeedback());

  return (
    <Field id={label} label={t('admin.assignTopic')}>
      <select
        className={INPUT}
        data-test={'unanswered-topic'}
        defaultValue={topic ?? ''}
        disabled={isPending}
        id={label}
        onChange={(event) =>
          execute({
            id,
            topic: TOPICS.find((item) => item === event.target.value) ?? null,
          })
        }
      >
        <option value={''}>{t('admin.noTopic')}</option>
        {TOPICS.map((item) => (
          <option key={item} value={item}>
            {t(`topics.${item}`)}
          </option>
        ))}
      </select>
    </Field>
  );
}

export function ReportStatusSelect({
  id,
  status,
}: {
  id: string;
  status: string;
}) {
  const t = useTranslations('askMu');
  const label = useId();
  const { execute, isPending } = useAction(
    setReportStatusAction,
    useFeedback(),
  );

  return (
    <Field id={label} label={t('admin.reportStatus')}>
      <select
        className={INPUT}
        data-test={'report-status'}
        defaultValue={status}
        disabled={isPending}
        id={label}
        onChange={(event) => {
          const next = REPORT_STATUSES.find(
            (item) => item === event.target.value,
          );

          if (next) {
            execute({ id, status: next });
          }
        }}
      >
        {REPORT_STATUSES.map((item) => (
          <option key={item} value={item}>
            {t(`admin.reportStatuses.${item}`)}
          </option>
        ))}
      </select>
    </Field>
  );
}
