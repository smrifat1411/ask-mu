'use client';

import { useState } from 'react';

import { zodResolver } from '@hookform/resolvers/zod';
import { BookOpen, Building2, Bus, GraduationCap } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useAction } from 'next-safe-action/hooks';
import { useForm, useWatch } from 'react-hook-form';
import type * as z from 'zod';

import { Link, useRouter } from '@kit/i18n/navigation';
import { cn } from '@kit/ui/utils';

import { DoelLottie } from '~/components/doel';
import pathsConfig from '~/config/paths.config';

import { Sheet } from '../../../_components/sheet';
import {
  BUTTON_PRIMARY,
  Field,
  ICON,
  INPUT,
  LABEL,
  LINK,
  WarnBanner,
  invalid,
} from '../../../_components/ui';
import {
  DEPARTMENTS,
  JOINABLE_ROLES,
  OnboardingSchema,
} from '../_lib/onboarding.schema';
import { submitOnboardingAction } from '../_lib/server/server-actions';

const ROLE_ICONS = {
  student: GraduationCap,
  teacher: BookOpen,
  staff: Building2,
  driver: Bus,
};

export function OnboardingForm({
  defaultValues,
}: {
  defaultValues: z.input<typeof OnboardingSchema>;
}) {
  const t = useTranslations('askMu');
  const tr = useTranslations();
  const router = useRouter();
  const [submitted, setSubmitted] = useState<string | null>(null);
  const { execute, isPending, result } = useAction(submitOnboardingAction, {
    onSuccess: ({ input }) => setSubmitted(input.role),
  });

  const form = useForm({
    resolver: zodResolver(OnboardingSchema),
    defaultValues,
  });

  const role = useWatch({ control: form.control, name: 'role' });
  const errors = form.formState.errors;

  // The schema's messages are full keys, such as askMu.errors.invalidBatch
  const error = (name: keyof typeof errors) => {
    const message = errors[name]?.message;

    return message ? tr(message) : undefined;
  };

  return (
    <>
      <Sheet
        closeLabel={t('nav.account')}
        data-test={'onboarding-submitted'}
        onClose={() => router.push(pathsConfig.app.home)}
        open={submitted !== null}
        title={t('status.pending.title')}
      >
        <div className={'flex flex-col items-center gap-3 text-center'}>
          <span
            className={
              'bg-mascot-plate grid size-[120px] place-items-center rounded-full'
            }
          >
            <DoelLottie className={'size-[104px]'} mood={'success'} />
          </span>

          <p className={'text-ink-muted max-w-[32ch] text-sm leading-[22px]'}>
            {t(
              submitted === 'student'
                ? 'status.pending.student'
                : 'status.pending.other',
            )}
          </p>

          <Link className={BUTTON_PRIMARY} href={pathsConfig.app.home}>
            {t('nav.account')}
          </Link>
        </div>
      </Sheet>

      <form
        className={'flex flex-col gap-4'}
        data-test={'onboarding-form'}
        noValidate
        onSubmit={form.handleSubmit((data) => execute(data))}
      >
        {result.serverError ? (
          <WarnBanner data-test={'onboarding-error'}>
            {t(`errors.${result.serverError}`)}
          </WarnBanner>
        ) : null}

        <fieldset className={'flex flex-col gap-1.5'}>
          <legend className={cn(LABEL, 'mb-1.5')}>
            {t('onboarding.role')}
          </legend>

          <div className={'grid grid-cols-2 gap-2'}>
            {JOINABLE_ROLES.map((item) => {
              const Icon = ROLE_ICONS[item];

              return (
                <label
                  className={
                    'border-line-strong bg-surface-raised has-checked:border-brand has-checked:bg-brand-soft has-checked:inset-ring-brand has-focus-visible:outline-ring flex min-h-[52px] cursor-pointer items-center gap-2 rounded-[14px] border px-3 text-sm leading-5 font-semibold has-checked:inset-ring-1 has-focus-visible:outline-2 has-focus-visible:outline-offset-2'
                  }
                  key={item}
                >
                  <input
                    className={'sr-only'}
                    data-test={`onboarding-role-${item}`}
                    type={'radio'}
                    value={item}
                    {...form.register('role')}
                  />

                  <Icon {...ICON} className={'size-5 shrink-0'} />

                  {t(`roles.${item}`)}
                </label>
              );
            })}
          </div>
        </fieldset>

        {role === 'student' || role === 'teacher' ? (
          <Field
            error={error('department')}
            id={'onboarding-department'}
            label={t('onboarding.department')}
          >
            <select
              className={INPUT}
              data-test={'onboarding-department'}
              id={'onboarding-department'}
              {...invalid('onboarding-department', errors.department)}
              {...form.register('department', {
                setValueAs: (value) => value || undefined,
              })}
            >
              <option value={''}>{t('onboarding.selectDepartment')}</option>

              {DEPARTMENTS.map((item) => (
                <option key={item} value={item}>
                  {t(`departments.${item}`)}
                </option>
              ))}
            </select>
          </Field>
        ) : null}

        {role === 'student' ? (
          <>
            <Field
              error={error('studentId')}
              id={'onboarding-student-id'}
              label={t('onboarding.studentId')}
            >
              <input
                autoComplete={'off'}
                className={INPUT}
                data-test={'onboarding-student-id'}
                id={'onboarding-student-id'}
                maxLength={20}
                placeholder={'232-115-041'}
                {...invalid('onboarding-student-id', errors.studentId)}
                {...form.register('studentId')}
              />
            </Field>

            <Field
              error={error('batch')}
              hint={t('onboarding.batchHint')}
              id={'onboarding-batch'}
              label={t('onboarding.batch')}
            >
              <input
                className={INPUT}
                data-test={'onboarding-batch'}
                id={'onboarding-batch'}
                inputMode={'numeric'}
                maxLength={3}
                {...invalid('onboarding-batch', errors.batch)}
                {...form.register('batch')}
              />
            </Field>
          </>
        ) : null}

        <div className={'flex flex-col gap-1.5'}>
          <div className={'flex items-start gap-3 text-sm leading-[22px]'}>
            <input
              className={'accent-brand mt-0 size-[22px] shrink-0'}
              data-test={'onboarding-consent'}
              id={'onboarding-consent'}
              type={'checkbox'}
              {...invalid('onboarding-consent', errors.consent)}
              {...form.register('consent')}
            />

            <span>
              <label htmlFor={'onboarding-consent'}>
                {t('onboarding.consent')}
              </label>{' '}
              <Link
                className={cn(LINK, 'inline min-h-0 underline-offset-4')}
                href={pathsConfig.app.privacy}
                // A new tab, so what was typed here stays
                target={'_blank'}
              >
                {t('onboarding.privacyLink')}
              </Link>
            </span>
          </div>

          {error('consent') ? (
            <span
              className={
                'text-stamp-ink text-[13px] leading-[18px] font-medium'
              }
              id={'onboarding-consent-error'}
              role={'alert'}
            >
              {error('consent')}
            </span>
          ) : null}
        </div>

        <button
          className={BUTTON_PRIMARY}
          data-test={'onboarding-submit'}
          disabled={isPending || submitted !== null}
          type={'submit'}
        >
          {t('onboarding.submit')}
        </button>
      </form>
    </>
  );
}
