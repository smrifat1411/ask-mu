'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { useTranslations } from 'next-intl';
import { useAction } from 'next-safe-action/hooks';
import { useForm, useWatch } from 'react-hook-form';
import type * as z from 'zod';

import { Alert, AlertDescription } from '@kit/ui/alert';
import { Button } from '@kit/ui/button';
import {
  Form,
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@kit/ui/form';
import { Input } from '@kit/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@kit/ui/select';
import { Trans } from '@kit/ui/trans';

import {
  DEPARTMENTS,
  JOINABLE_ROLES,
  OnboardingSchema,
} from '../_lib/onboarding.schema';
import { submitOnboardingAction } from '../_lib/server/server-actions';

export function OnboardingForm({
  defaultValues,
}: {
  defaultValues: z.input<typeof OnboardingSchema>;
}) {
  const t = useTranslations('askMu');
  const { execute, isPending, result } = useAction(submitOnboardingAction);

  const form = useForm({
    resolver: zodResolver(OnboardingSchema),
    defaultValues,
  });

  const role = useWatch({ control: form.control, name: 'role' });

  return (
    <Form {...form}>
      <form
        className={'flex flex-col gap-4'}
        data-test={'onboarding-form'}
        onSubmit={form.handleSubmit((data) => execute(data))}
      >
        {result.serverError ? (
          <Alert variant={'destructive'} data-test={'onboarding-error'}>
            <AlertDescription>
              <Trans i18nKey={`askMu.errors.${result.serverError}`} />
            </AlertDescription>
          </Alert>
        ) : null}

        <FormField
          name={'role'}
          render={({ field }) => (
            <FormItem>
              <FormLabel>
                <Trans i18nKey={'askMu.onboarding.role'} />
              </FormLabel>

              <Select value={field.value} onValueChange={field.onChange}>
                <FormControl>
                  <SelectTrigger
                    className={'w-full'}
                    data-test={'onboarding-role'}
                  >
                    <SelectValue>
                      {(value: (typeof JOINABLE_ROLES)[number]) =>
                        t(`roles.${value}`)
                      }
                    </SelectValue>
                  </SelectTrigger>
                </FormControl>

                <SelectContent>
                  {JOINABLE_ROLES.map((item) => (
                    <SelectItem
                      key={item}
                      value={item}
                      data-test={`onboarding-role-${item}`}
                    >
                      {t(`roles.${item}`)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>

              <FormMessage />
            </FormItem>
          )}
        />

        {role === 'student' || role === 'teacher' ? (
          <FormField
            name={'department'}
            render={({ field }) => (
              <FormItem>
                <FormLabel>
                  <Trans i18nKey={'askMu.onboarding.department'} />
                </FormLabel>

                <Select
                  value={field.value ?? null}
                  onValueChange={field.onChange}
                >
                  <FormControl>
                    <SelectTrigger
                      className={'w-full'}
                      data-test={'onboarding-department'}
                    >
                      <SelectValue
                        placeholder={t('onboarding.selectDepartment')}
                      >
                        {(value: (typeof DEPARTMENTS)[number] | null) =>
                          value
                            ? t(`departments.${value}`)
                            : t('onboarding.selectDepartment')
                        }
                      </SelectValue>
                    </SelectTrigger>
                  </FormControl>

                  <SelectContent>
                    {DEPARTMENTS.map((item) => (
                      <SelectItem
                        key={item}
                        value={item}
                        data-test={`onboarding-department-${item}`}
                      >
                        {t(`departments.${item}`)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>

                <FormMessage />
              </FormItem>
            )}
          />
        ) : null}

        {role === 'student' ? (
          <>
            <FormField
              name={'studentId'}
              render={({ field }) => (
                <FormItem>
                  <FormLabel>
                    <Trans i18nKey={'askMu.onboarding.studentId'} />
                  </FormLabel>

                  <FormControl>
                    <Input
                      autoComplete={'off'}
                      data-test={'onboarding-student-id'}
                      maxLength={20}
                      {...field}
                    />
                  </FormControl>

                  <FormMessage />
                </FormItem>
              )}
            />

            <FormField
              name={'batch'}
              render={({ field }) => (
                <FormItem>
                  <FormLabel>
                    <Trans i18nKey={'askMu.onboarding.batch'} />
                  </FormLabel>

                  <FormControl>
                    <Input
                      data-test={'onboarding-batch'}
                      inputMode={'numeric'}
                      maxLength={3}
                      {...field}
                    />
                  </FormControl>

                  <FormDescription>
                    <Trans i18nKey={'askMu.onboarding.batchHint'} />
                  </FormDescription>

                  <FormMessage />
                </FormItem>
              )}
            />
          </>
        ) : null}

        <Button
          type={'submit'}
          disabled={isPending}
          data-test={'onboarding-submit'}
        >
          <Trans i18nKey={'askMu.onboarding.submit'} />
        </Button>
      </form>
    </Form>
  );
}
