'use client';

import { useId, useState } from 'react';

import { useTranslations } from 'next-intl';
import { useAction } from 'next-safe-action/hooks';

import { toast } from '@kit/ui/sonner';

import {
  BUTTON_PRIMARY,
  CARD,
  Field,
  HINT,
  INPUT,
  invalid,
} from '../../../_components/ui';
import { PASSWORD_MAX, PASSWORD_MIN } from '../_lib/password.schema';
import { changePasswordAction } from '../_lib/server/server-actions';

type Errors = Partial<Record<'current' | 'password' | 'repeat', string>>;

/** Change your own password: the current one, then the new one twice. */
export function PasswordForm() {
  const t = useTranslations('askMu');
  const id = useId();
  const [errors, setErrors] = useState<Errors>({});

  const { execute, isPending } = useAction(changePasswordAction, {
    onSuccess: () => {
      toast.success(t('settings.passwordChanged'));
      setErrors({});
    },
    onError: ({ error }) => {
      const code = error.serverError ?? 'ask_mu_unknown';
      const field =
        code === 'ask_mu_wrong_password'
          ? 'current'
          : code === 'ask_mu_unknown' || code === 'ask_mu_not_allowed'
            ? null
            : 'password';
      const message = t(`errors.${code}`);

      if (field) {
        setErrors({ [field]: message });
      } else {
        toast.error(message);
      }
    },
  });

  const field = (name: keyof Errors, autoComplete: string) => ({
    autoComplete,
    className: INPUT,
    id: `${id}-${name}`,
    name,
    type: 'password',
    'data-test': `password-${name}`,
    ...invalid(`${id}-${name}`, errors[name]),
  });

  return (
    <section className={`${CARD} flex flex-col gap-3 p-4`}>
      <div className={'flex flex-col gap-1'}>
        <h2 className={'text-[15px] leading-[22px] font-semibold'}>
          {t('settings.password')}
        </h2>

        <p className={HINT}>{t('settings.passwordText')}</p>
      </div>

      <form
        className={'flex flex-col gap-4'}
        data-test={'password-form'}
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          const form = event.currentTarget;
          const data = new FormData(form);
          const current = String(data.get('current') ?? '');
          const password = String(data.get('password') ?? '');
          const repeat = String(data.get('repeat') ?? '');

          const found: Errors = {};

          if (!current) {
            found.current = t('errors.currentPasswordRequired');
          }

          if (
            password.length < PASSWORD_MIN ||
            password.length > PASSWORD_MAX
          ) {
            found.password = t('errors.passwordLength', {
              min: PASSWORD_MIN,
              max: PASSWORD_MAX,
            });
          } else if (password !== repeat) {
            found.repeat = t('errors.passwordMismatch');
          }

          setErrors(found);

          if (Object.keys(found).length === 0) {
            execute({ current, password });
            form.reset();
          }
        }}
      >
        <Field
          error={errors.current}
          id={`${id}-current`}
          label={t('settings.currentPassword')}
        >
          <input {...field('current', 'current-password')} />
        </Field>

        <Field
          error={errors.password}
          hint={t('settings.passwordHint', {
            min: PASSWORD_MIN,
            max: PASSWORD_MAX,
          })}
          id={`${id}-password`}
          label={t('settings.newPassword')}
        >
          <input {...field('password', 'new-password')} />
        </Field>

        <Field
          error={errors.repeat}
          id={`${id}-repeat`}
          label={t('settings.repeatPassword')}
        >
          <input {...field('repeat', 'new-password')} />
        </Field>

        <button
          className={BUTTON_PRIMARY}
          data-test={'password-submit'}
          disabled={isPending}
          type={'submit'}
        >
          {t('settings.changePassword')}
        </button>
      </form>
    </section>
  );
}
