'use client';

import { useId, useState } from 'react';

import { useTranslations } from 'next-intl';
import { useAction } from 'next-safe-action/hooks';

import { Button } from '@kit/ui/button';
import { Label } from '@kit/ui/label';
import { NativeSelect, NativeSelectOption } from '@kit/ui/native-select';
import { toast } from '@kit/ui/sonner';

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

function useFeedback() {
  const t = useTranslations('askMu');

  return {
    onError: ({ error }: { error: { serverError?: string } }) => {
      toast.error(t(`errors.${error.serverError ?? 'ask_mu_unknown'}`));
    },
    onSuccess: () => {
      toast.success(t('admin.saved'));
    },
  };
}

type Role = (typeof ROLES)[number];

export function UserForm({
  user,
  offices,
}: {
  user: {
    account_id: string;
    role: Role;
    status: string;
    office: string | null;
  };
  offices: string[];
}) {
  const t = useTranslations('askMu');
  const id = useId();
  const [role, setRole] = useState<Role>(user.role);
  const { execute, isPending } = useAction(updateUserAction, useFeedback());

  // An office that no row names any more still shows, so saving does not drop it
  const officeChoices =
    user.office && !offices.includes(user.office)
      ? [user.office, ...offices]
      : offices;

  return (
    <form
      className={'flex flex-wrap items-end gap-3'}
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
      <div className={'flex flex-col gap-1.5'}>
        <Label htmlFor={`${id}-role`}>{t('profile.role')}</Label>
        <NativeSelect
          data-test={'user-role'}
          id={`${id}-role`}
          value={role}
          onChange={(event) => setRole(event.target.value as Role)}
        >
          {ROLES.map((item) => (
            <NativeSelectOption key={item} value={item}>
              {t(`roles.${item}`)}
            </NativeSelectOption>
          ))}
        </NativeSelect>
      </div>

      <div className={'flex flex-col gap-1.5'}>
        <Label htmlFor={`${id}-status`}>{t('admin.status')}</Label>
        <NativeSelect
          data-test={'user-status'}
          defaultValue={''}
          id={`${id}-status`}
          name={'status'}
        >
          <NativeSelectOption value={''}>
            {t('admin.keepStatus', {
              status: t(`admin.statuses.${user.status}`),
            })}
          </NativeSelectOption>
          {ADMIN_STATUSES.filter((item) => item !== user.status).map((item) => (
            <NativeSelectOption key={item} value={item}>
              {t(`admin.statuses.${item}`)}
            </NativeSelectOption>
          ))}
        </NativeSelect>
      </div>

      {role === 'staff' ? (
        <div className={'flex flex-col gap-1.5'}>
          <Label htmlFor={`${id}-office`}>{t('admin.office')}</Label>
          <NativeSelect
            className={'max-w-64'}
            data-test={'user-office'}
            defaultValue={user.office ?? ''}
            id={`${id}-office`}
            name={'office'}
          >
            <NativeSelectOption value={''}>
              {t('admin.noOffice')}
            </NativeSelectOption>
            {officeChoices.map((office) => (
              <NativeSelectOption key={office} value={office}>
                {office}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </div>
      ) : null}

      <Button
        data-test={'user-save'}
        disabled={isPending}
        size={'sm'}
        type={'submit'}
      >
        {t('admin.save')}
      </Button>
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
    <div className={'flex flex-col gap-1.5'}>
      <Label className={'sr-only'} htmlFor={label}>
        {t('admin.assignTopic')}
      </Label>
      <NativeSelect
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
        <NativeSelectOption value={''}>{t('admin.noTopic')}</NativeSelectOption>
        {TOPICS.map((item) => (
          <NativeSelectOption key={item} value={item}>
            {t(`topics.${item}`)}
          </NativeSelectOption>
        ))}
      </NativeSelect>
    </div>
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
    <div className={'flex flex-col gap-1.5'}>
      <Label className={'sr-only'} htmlFor={label}>
        {t('admin.reportStatus')}
      </Label>
      <NativeSelect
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
          <NativeSelectOption key={item} value={item}>
            {t(`admin.reportStatuses.${item}`)}
          </NativeSelectOption>
        ))}
      </NativeSelect>
    </div>
  );
}
