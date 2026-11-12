'use client';

import { useState } from 'react';

import { zodResolver } from '@hookform/resolvers/zod';
import { Paperclip } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useAction } from 'next-safe-action/hooks';
import { useForm } from 'react-hook-form';
import type * as z from 'zod';

import { useSupabase } from '@kit/supabase/hooks/use-supabase';

import {
  BUTTON_PRIMARY,
  Field,
  ICON,
  INPUT,
  LABEL,
  TEXTAREA,
  WarnBanner,
  invalid,
} from '../../../../_components/ui';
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

type Values = z.input<typeof NoticeSchema>;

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
  const tr = useTranslations();
  const client = useSupabase();
  const { execute, isPending, result } = useAction(addNoticeAction);

  const [file, setFile] = useState<File | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [isUploading, setIsUploading] = useState(false);

  const form = useForm<Values>({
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

  const errors = form.formState.errors;
  const error = (name: keyof Values) => {
    const message = errors[name]?.message;

    return message ? tr(message) : undefined;
  };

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

  const onSubmit = async (data: Values) => {
    setFileError(null);

    try {
      setIsUploading(true);

      const attachmentUrl = file ? await upload(file) : '';

      // A disabled select sends nothing, so the locked department goes in by hand
      execute({
        ...data,
        department: lockedDepartment ?? data.department,
        attachmentUrl,
      });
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
    <form
      className={'flex flex-col gap-4'}
      data-test={'notice-form'}
      noValidate
      onSubmit={form.handleSubmit(onSubmit)}
    >
      {result.serverError ? (
        <WarnBanner data-test={'notice-form-error'}>
          {t(`errors.${result.serverError}`)}
        </WarnBanner>
      ) : null}

      <Field
        error={error('title')}
        id={'nf-title'}
        label={t('noticeForm.title')}
      >
        <input
          className={INPUT}
          data-test={'notice-form-title'}
          id={'nf-title'}
          {...invalid('nf-title', errors.title)}
          {...form.register('title')}
        />
      </Field>

      <Field error={error('body')} id={'nf-body'} label={t('noticeForm.body')}>
        <textarea
          className={TEXTAREA}
          data-test={'notice-form-body'}
          id={'nf-body'}
          rows={6}
          {...invalid('nf-body', errors.body)}
          {...form.register('body')}
        />
      </Field>

      <Field id={'nf-category'} label={t('noticeForm.category')}>
        <select
          className={INPUT}
          data-test={'notice-form-category'}
          id={'nf-category'}
          {...form.register('category')}
        >
          {NOTICE_CATEGORIES.map((category) => (
            <option key={category} value={category}>
              {t(`notices.categories.${category}`)}
            </option>
          ))}
        </select>
      </Field>

      <Field id={'nf-channel'} label={t('noticeForm.channel')}>
        <select
          className={INPUT}
          data-test={'notice-form-channel'}
          id={'nf-channel'}
          {...form.register('channel')}
        >
          {channels.map((channel) => (
            <option key={channel} value={channel}>
              {t(`noticeForm.channels.${channel}`)}
            </option>
          ))}
        </select>
      </Field>

      <Field id={'nf-department'} label={t('noticeForm.department')}>
        <select
          className={INPUT}
          data-test={'notice-form-department'}
          disabled={Boolean(lockedDepartment)}
          id={'nf-department'}
          {...form.register('department')}
        >
          <option value={''}>{t('notices.forEveryone')}</option>

          {DEPARTMENTS.map((department) => (
            <option key={department} value={department}>
              {t(`departments.${department}`)}
            </option>
          ))}
        </select>
      </Field>

      <div className={'grid grid-cols-2 gap-3'}>
        <Field
          error={error('batch')}
          id={'nf-batch'}
          label={t('noticeForm.batch')}
        >
          <input
            className={INPUT}
            data-test={'notice-form-batch'}
            id={'nf-batch'}
            inputMode={'numeric'}
            maxLength={3}
            placeholder={t('notices.batchPlaceholder')}
            {...invalid('nf-batch', errors.batch)}
            {...form.register('batch')}
          />
        </Field>

        <Field
          error={error('publishedOn')}
          id={'nf-date'}
          label={t('noticeForm.date')}
        >
          <input
            className={INPUT}
            data-test={'notice-form-date'}
            id={'nf-date'}
            max={today}
            type={'date'}
            {...invalid('nf-date', errors.publishedOn)}
            {...form.register('publishedOn')}
          />
        </Field>
      </div>

      <Field
        error={error('originalUrl')}
        id={'nf-link'}
        label={t('noticeForm.link')}
      >
        <input
          className={INPUT}
          data-test={'notice-form-link'}
          id={'nf-link'}
          inputMode={'url'}
          placeholder={'https://'}
          {...invalid('nf-link', errors.originalUrl)}
          {...form.register('originalUrl')}
        />
      </Field>

      <div className={'flex flex-col gap-1.5'}>
        <span className={LABEL}>{t('noticeForm.file')}</span>

        {/* The whole box is the file input's label, so a tap anywhere opens the picker */}
        <label
          className={
            'border-line-strong bg-surface-raised text-ink-muted has-focus-visible:outline-ring flex cursor-pointer items-center gap-3 rounded-[14px] border border-dashed p-4 text-sm leading-[22px] has-focus-visible:outline-2 has-focus-visible:outline-offset-2'
          }
        >
          <Paperclip {...ICON} className={'size-5 shrink-0'} />

          <span className={'min-w-0 wrap-anywhere'}>
            {file
              ? file.name
              : `${t('noticeForm.chooseFile')} · ${t('noticeForm.fileHint')}`}
          </span>

          <input
            accept={Object.keys(FILE_TYPES).join(',')}
            className={'sr-only'}
            data-test={'notice-form-file'}
            onChange={(event) => onFileChange(event.target.files?.[0] ?? null)}
            type={'file'}
          />
        </label>

        {fileError ? (
          <span
            className={'text-stamp-ink text-[13px] leading-[18px] font-medium'}
            data-test={'notice-form-file-error'}
            role={'alert'}
          >
            {t(`errors.${fileError}`)}
          </span>
        ) : null}
      </div>

      <button
        className={BUTTON_PRIMARY}
        data-test={'notice-form-submit'}
        disabled={busy}
        type={'submit'}
      >
        {t('noticeForm.submit')}
      </button>
    </form>
  );
}
