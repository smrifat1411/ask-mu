'use client';

import { useId, useState } from 'react';

import { useTranslations } from 'next-intl';
import { useAction } from 'next-safe-action/hooks';

import { Badge } from '@kit/ui/badge';
import { Button } from '@kit/ui/button';
import { Input } from '@kit/ui/input';
import { Label } from '@kit/ui/label';
import { toast } from '@kit/ui/sonner';
import { Textarea } from '@kit/ui/textarea';

import {
  approveContentAction,
  editContentAction,
  rejectContentAction,
} from '../_lib/server/server-actions';

export type ReviewRow = {
  key: string;
  kind: string;
  topic: string | null;
  title_en: string | null;
  title_bn: string | null;
  body_en: string | null;
  body_bn: string | null;
  office: string | null;
  contact: string | null;
  source_url: string | null;
  needs_review: boolean;
  last_reviewed_at: string | null;
  rejected_at: string | null;
  edited_at: string | null;
};

function stateOf(row: ReviewRow) {
  if (row.rejected_at) {
    return 'rejected';
  }

  if (!row.last_reviewed_at) {
    return 'draft';
  }

  return row.needs_review ? 'flagged' : 'approved';
}

export function ContentReviewCard({ row }: { row: ReviewRow }) {
  const t = useTranslations('askMu');
  const [editing, setEditing] = useState(false);
  const state = stateOf(row);

  const onError = ({ error }: { error: { serverError?: string } }) => {
    toast.error(t(`errors.${error.serverError ?? 'ask_mu_unknown'}`));
  };

  const approve = useAction(approveContentAction, { onError });
  const reject = useAction(rejectContentAction, { onError });
  const edit = useAction(editContentAction, {
    onError,
    onSuccess: ({ data }) => {
      setEditing(false);
      toast.success(t(data?.searchable ? 'review.saved' : 'review.savedLater'));
    },
  });

  const busy = approve.isPending || reject.isPending || edit.isPending;

  return (
    <article
      className={'bg-card flex flex-col gap-4 rounded-2xl border p-4'}
      data-key={row.key}
      data-state={state}
      data-test={'review-content'}
    >
      <div className={'flex flex-wrap items-center gap-2 text-sm'}>
        <Badge variant={state === 'approved' ? 'secondary' : 'outline'}>
          {t(`review.states.${state}`)}
        </Badge>

        {row.edited_at ? (
          <Badge variant={'outline'}>{t('review.edited')}</Badge>
        ) : null}

        <span className={'text-muted-foreground'}>
          {[
            t(`review.kinds.${row.kind}`),
            row.topic ? t(`topics.${row.topic}`) : null,
            row.office,
          ]
            .filter(Boolean)
            .join(' · ')}
        </span>
      </div>

      {editing ? (
        <EditForm
          busy={busy}
          row={row}
          onCancel={() => setEditing(false)}
          onSave={(values) => edit.execute(values)}
        />
      ) : (
        <>
          <div className={'grid gap-4 sm:grid-cols-2'}>
            <Side body={row.body_en} lang={'en'} title={row.title_en} />
            <Side body={row.body_bn} lang={'bn'} title={row.title_bn} />
          </div>

          <dl className={'grid gap-1 text-sm'}>
            {row.contact ? (
              <div className={'flex gap-2'}>
                <dt className={'text-muted-foreground'}>
                  {t('knowledge.contact')}
                </dt>
                <dd className={'break-all'}>{row.contact}</dd>
              </div>
            ) : null}

            {row.source_url ? (
              <div className={'flex gap-2'}>
                <dt className={'text-muted-foreground'}>
                  {t('knowledge.source')}
                </dt>
                <dd className={'min-w-0'}>
                  <a
                    className={'break-all underline underline-offset-4'}
                    href={row.source_url}
                    rel={'noreferrer'}
                    target={'_blank'}
                  >
                    {row.source_url}
                  </a>
                </dd>
              </div>
            ) : null}
          </dl>

          <div className={'flex flex-wrap gap-2'}>
            {state === 'draft' ||
            state === 'flagged' ||
            state === 'rejected' ? (
              <Button
                data-test={'review-approve'}
                disabled={busy}
                onClick={() => approve.execute({ key: row.key })}
              >
                {t('review.approve')}
              </Button>
            ) : null}

            <Button
              data-test={'review-edit'}
              disabled={busy}
              variant={'outline'}
              onClick={() => setEditing(true)}
            >
              {t('review.edit')}
            </Button>

            {state !== 'rejected' ? (
              <Button
                data-test={'review-reject'}
                disabled={busy}
                variant={'ghost'}
                onClick={() => reject.execute({ key: row.key })}
              >
                {t('review.reject')}
              </Button>
            ) : null}
          </div>
        </>
      )}
    </article>
  );
}

function Side({
  title,
  body,
  lang,
}: {
  title: string | null;
  body: string | null;
  lang: 'en' | 'bn';
}) {
  const t = useTranslations('askMu');

  return (
    <div className={'flex min-w-0 flex-col gap-1'} lang={lang}>
      <span className={'text-muted-foreground text-xs'}>
        {t(`knowledge.languages.${lang}`)}
      </span>

      {title ? (
        <h3 className={'font-semibold'}>{title}</h3>
      ) : (
        <p className={'text-destructive text-sm'}>{t('review.missing')}</p>
      )}

      {body ? (
        <p className={'text-sm break-words whitespace-pre-line'}>{body}</p>
      ) : (
        <p className={'text-destructive text-sm'}>{t('review.missing')}</p>
      )}
    </div>
  );
}

type EditValues = {
  key: string;
  titleEn: string;
  titleBn: string;
  bodyEn: string;
  bodyBn: string;
  contact: string;
};

function EditForm({
  row,
  busy,
  onSave,
  onCancel,
}: {
  row: ReviewRow;
  busy: boolean;
  onSave: (values: EditValues) => void;
  onCancel: () => void;
}) {
  const t = useTranslations('askMu.review');
  const id = useId();

  return (
    <form
      className={'flex flex-col gap-4'}
      data-test={'review-edit-form'}
      onSubmit={(event) => {
        event.preventDefault();
        const form = new FormData(event.currentTarget);
        const value = (name: string) => String(form.get(name) ?? '');

        onSave({
          key: row.key,
          titleEn: value('titleEn'),
          titleBn: value('titleBn'),
          bodyEn: value('bodyEn'),
          bodyBn: value('bodyBn'),
          contact: value('contact'),
        });
      }}
    >
      <p className={'text-muted-foreground text-sm'}>{t('editHint')}</p>

      <div className={'grid gap-4 sm:grid-cols-2'}>
        <div className={'flex flex-col gap-2'}>
          <Label htmlFor={`${id}-title-en`}>{t('titleEn')}</Label>
          <Input
            defaultValue={row.title_en ?? ''}
            id={`${id}-title-en`}
            maxLength={300}
            name={'titleEn'}
            required
          />
        </div>

        <div className={'flex flex-col gap-2'}>
          <Label htmlFor={`${id}-title-bn`}>{t('titleBn')}</Label>
          <Input
            defaultValue={row.title_bn ?? ''}
            id={`${id}-title-bn`}
            lang={'bn'}
            maxLength={300}
            name={'titleBn'}
            required
          />
        </div>

        <div className={'flex flex-col gap-2'}>
          <Label htmlFor={`${id}-body-en`}>{t('bodyEn')}</Label>
          <Textarea
            data-test={'review-body-en'}
            defaultValue={row.body_en ?? ''}
            id={`${id}-body-en`}
            maxLength={5000}
            name={'bodyEn'}
            required
            rows={8}
          />
        </div>

        <div className={'flex flex-col gap-2'}>
          <Label htmlFor={`${id}-body-bn`}>{t('bodyBn')}</Label>
          <Textarea
            defaultValue={row.body_bn ?? ''}
            id={`${id}-body-bn`}
            lang={'bn'}
            maxLength={5000}
            name={'bodyBn'}
            required
            rows={8}
          />
        </div>
      </div>

      <div className={'flex flex-col gap-2'}>
        <Label htmlFor={`${id}-contact`}>{t('contact')}</Label>
        <Input
          defaultValue={row.contact ?? ''}
          id={`${id}-contact`}
          maxLength={300}
          name={'contact'}
        />
      </div>

      <div className={'flex flex-wrap gap-2'}>
        <Button data-test={'review-save'} disabled={busy} type={'submit'}>
          {t('save')}
        </Button>

        <Button
          disabled={busy}
          type={'button'}
          variant={'ghost'}
          onClick={onCancel}
        >
          {t('cancel')}
        </Button>
      </div>
    </form>
  );
}
