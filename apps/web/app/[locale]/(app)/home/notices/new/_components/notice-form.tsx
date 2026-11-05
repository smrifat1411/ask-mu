'use client';

import { useState } from 'react';

import { zodResolver } from '@hookform/resolvers/zod';
import { useTranslations } from 'next-intl';
import { useAction } from 'next-safe-action/hooks';
import { useForm } from 'react-hook-form';
import type * as z from 'zod';

import { useSupabase } from '@kit/supabase/hooks/use-supabase';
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
import { NativeSelect, NativeSelectOption } from '@kit/ui/native-select';
import { Textarea } from '@kit/ui/textarea';
import { Trans } from '@kit/ui/trans';

import {
  CHANNELS,
  DEPARTMENTS,
  FILE_TYPES,
  FORWARD_CHANNELS,
  MAX_FILE_BYTES,
  NOTICE_CATEGORIES,
  NoticeSchema,
} from '../_lib/notice.schema';
import { addNoticeAction } from '../_lib/server/server-actions';

const BUCKET = 'notice_files';

export function NoticeForm({
  userId,
  today,
  forwardOnly,
  lockedDepartment,
}: {
  userId: string;
  today: string;
  // A Class Rep always forwards, so "posted here" is not offered
  forwardOnly: boolean;
  // A teacher posts for their own department only
  lockedDepartment?: (typeof DEPARTMENTS)[number];
}) {
  const t = useTranslations('askMu');
  const client = useSupabase();
  const { execute, isPending, result } = useAction(addNoticeAction);

  const [file, setFile] = useState<File | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [isUploading, setIsUploading] = useState(false);

  const form = useForm<z.input<typeof NoticeSchema>>({
    resolver: zodResolver(NoticeSchema),
    defaultValues: {
      title: '',
      body: '',
      category: 'general',
      channel: forwardOnly ? 'whatsapp' : 'manual',
      publishedOn: today,
      department: lockedDepartment ?? '',
      batch: '',
      originalUrl: '',
      attachmentUrl: '',
    },
  });

  const onFileChange = (selected: File | null) => {
    setFile(null);
    setFileError(null);

    if (!selected) {
      return;
    }

    if (!FILE_TYPES[selected.type]) {
      setFileError('fileType');
    } else if (selected.size > MAX_FILE_BYTES) {
      setFileError('fileSize');
    } else {
      setFile(selected);
    }
  };

  // Files go straight to storage: server actions cap the request size far below 10 MB
  const upload = async (selected: File) => {
    const path = `${userId}/${crypto.randomUUID()}.${FILE_TYPES[selected.type]}`;
    const bucket = client.storage.from(BUCKET);

    const { error } = await bucket.upload(path, selected, {
      contentType: selected.type,
    });

    if (error) {
      throw error;
    }

    return bucket.getPublicUrl(path).data.publicUrl;
  };

  const onSubmit = async (data: z.input<typeof NoticeSchema>) => {
    setFileError(null);

    try {
      setIsUploading(true);

      const attachmentUrl = file ? await upload(file) : '';

      execute({ ...data, attachmentUrl });
    } catch (error) {
      console.error(error);
      setFileError('fileUpload');
    } finally {
      setIsUploading(false);
    }
  };

  const busy = isPending || isUploading;
  const channels = forwardOnly ? FORWARD_CHANNELS : CHANNELS;

  return (
    <Form {...form}>
      <form
        className={'bg-card flex flex-col gap-4 rounded-2xl p-4 sm:p-6'}
        data-test={'notice-form'}
        onSubmit={form.handleSubmit(onSubmit)}
      >
        {result.serverError ? (
          <Alert data-test={'notice-form-error'} variant={'destructive'}>
            <AlertDescription>
              <Trans i18nKey={`askMu.errors.${result.serverError}`} />
            </AlertDescription>
          </Alert>
        ) : null}

        <FormField
          name={'title'}
          render={({ field }) => (
            <FormItem>
              <FormLabel>
                <Trans i18nKey={'askMu.noticeForm.title'} />
              </FormLabel>

              <FormControl>
                <Input data-test={'notice-form-title'} {...field} />
              </FormControl>

              <FormMessage />
            </FormItem>
          )}
        />

        <FormField
          name={'body'}
          render={({ field }) => (
            <FormItem>
              <FormLabel>
                <Trans i18nKey={'askMu.noticeForm.body'} />
              </FormLabel>

              <FormControl>
                <Textarea data-test={'notice-form-body'} rows={6} {...field} />
              </FormControl>

              <FormMessage />
            </FormItem>
          )}
        />

        <div className={'grid gap-4 sm:grid-cols-2'}>
          <FormField
            name={'category'}
            render={({ field }) => (
              <FormItem>
                <FormLabel>
                  <Trans i18nKey={'askMu.noticeForm.category'} />
                </FormLabel>

                <FormControl>
                  <NativeSelect
                    className={'w-full'}
                    data-test={'notice-form-category'}
                    {...field}
                  >
                    {NOTICE_CATEGORIES.map((category) => (
                      <NativeSelectOption key={category} value={category}>
                        {t(`notices.categories.${category}`)}
                      </NativeSelectOption>
                    ))}
                  </NativeSelect>
                </FormControl>

                <FormMessage />
              </FormItem>
            )}
          />

          <FormField
            name={'channel'}
            render={({ field }) => (
              <FormItem>
                <FormLabel>
                  <Trans i18nKey={'askMu.noticeForm.channel'} />
                </FormLabel>

                <FormControl>
                  <NativeSelect
                    className={'w-full'}
                    data-test={'notice-form-channel'}
                    {...field}
                  >
                    {channels.map((channel) => (
                      <NativeSelectOption key={channel} value={channel}>
                        {t(`noticeForm.channels.${channel}`)}
                      </NativeSelectOption>
                    ))}
                  </NativeSelect>
                </FormControl>

                <FormMessage />
              </FormItem>
            )}
          />

          <FormField
            name={'department'}
            render={({ field }) => (
              <FormItem>
                <FormLabel>
                  <Trans i18nKey={'askMu.noticeForm.department'} />
                </FormLabel>

                <FormControl>
                  <NativeSelect
                    className={'w-full'}
                    data-test={'notice-form-department'}
                    disabled={Boolean(lockedDepartment)}
                    {...field}
                  >
                    <NativeSelectOption value={''}>
                      {t('notices.forEveryone')}
                    </NativeSelectOption>

                    {DEPARTMENTS.map((department) => (
                      <NativeSelectOption key={department} value={department}>
                        {t(`departments.${department}`)}
                      </NativeSelectOption>
                    ))}
                  </NativeSelect>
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
                  <Trans i18nKey={'askMu.noticeForm.batch'} />
                </FormLabel>

                <FormControl>
                  <Input
                    data-test={'notice-form-batch'}
                    inputMode={'numeric'}
                    maxLength={3}
                    placeholder={t('notices.batchPlaceholder')}
                    {...field}
                  />
                </FormControl>

                <FormMessage />
              </FormItem>
            )}
          />

          <FormField
            name={'publishedOn'}
            render={({ field }) => (
              <FormItem>
                <FormLabel>
                  <Trans i18nKey={'askMu.noticeForm.date'} />
                </FormLabel>

                <FormControl>
                  <Input
                    data-test={'notice-form-date'}
                    max={today}
                    type={'date'}
                    {...field}
                  />
                </FormControl>

                <FormMessage />
              </FormItem>
            )}
          />

          <FormField
            name={'originalUrl'}
            render={({ field }) => (
              <FormItem>
                <FormLabel>
                  <Trans i18nKey={'askMu.noticeForm.link'} />
                </FormLabel>

                <FormControl>
                  <Input
                    data-test={'notice-form-link'}
                    inputMode={'url'}
                    placeholder={'https://'}
                    {...field}
                  />
                </FormControl>

                <FormMessage />
              </FormItem>
            )}
          />
        </div>

        <div className={'flex flex-col gap-1.5'}>
          <label className={'text-sm font-medium'} htmlFor={'notice-file'}>
            <Trans i18nKey={'askMu.noticeForm.file'} />
          </label>

          <Input
            accept={Object.keys(FILE_TYPES).join(',')}
            data-test={'notice-form-file'}
            id={'notice-file'}
            onChange={(event) => onFileChange(event.target.files?.[0] ?? null)}
            type={'file'}
          />

          {fileError ? (
            <p
              className={'text-destructive text-sm'}
              data-test={'notice-form-file-error'}
              role={'alert'}
            >
              <Trans i18nKey={`askMu.errors.${fileError}`} />
            </p>
          ) : (
            <FormDescription>
              <Trans i18nKey={'askMu.noticeForm.fileHint'} />
            </FormDescription>
          )}
        </div>

        <Button
          className={'w-fit'}
          data-test={'notice-form-submit'}
          disabled={busy}
          type={'submit'}
        >
          <Trans i18nKey={'askMu.noticeForm.submit'} />
        </Button>
      </form>
    </Form>
  );
}
