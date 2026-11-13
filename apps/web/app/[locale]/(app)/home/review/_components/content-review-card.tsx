'use client';

import { useId, useState } from 'react';

import {
  Check,
  ChevronDown,
  Pencil,
  RefreshCw,
  Settings,
  X,
} from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useAction } from 'next-safe-action/hooks';

import { toast } from '@kit/ui/sonner';
import { cn } from '@kit/ui/utils';

import { Sheet } from '../../../_components/sheet';
import {
  BADGE_QUIET,
  BADGE_REJECTED,
  BADGE_SUCCESS,
  BADGE_UNVERIFIED,
  BUTTON_GHOST,
  BUTTON_PRIMARY,
  BUTTON_SECONDARY,
  Field,
  HINT,
  ICON,
  INPUT,
  LINK,
  SMALL,
  TEXTAREA,
} from '../../../_components/ui';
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
  auto_approved: boolean;
  rejected_at: string | null;
  edited_at: string | null;
  // Uploaded rows: the PDF, link or note they came from (admins only can read it)
  source_page: number | null;
  knowledge_sources: { name: string } | null;
};

// An uploaded row may hold one language: the other is absent, not missing
function absent(row: ReviewRow, lang: 'en' | 'bn') {
  return lang === 'en'
    ? !row.title_en && !row.body_en
    : !row.title_bn && !row.body_bn;
}

function stateOf(row: ReviewRow) {
  if (row.rejected_at) {
    return 'rejected';
  }

  if (!row.last_reviewed_at) {
    return 'draft';
  }

  if (row.needs_review) {
    return 'flagged';
  }

  return row.auto_approved ? 'auto' : 'approved';
}

const STATE_BADGE = {
  draft: [BADGE_QUIET, null],
  flagged: [BADGE_UNVERIFIED, RefreshCw],
  auto: [BADGE_UNVERIFIED, Settings],
  approved: [BADGE_SUCCESS, Check],
  rejected: [BADGE_REJECTED, X],
} as const;

export function ContentReviewCard({ row }: { row: ReviewRow }) {
  const t = useTranslations('askMu');
  const [editing, setEditing] = useState(false);
  const state = stateOf(row);
  const [badge, Icon] = STATE_BADGE[state];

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
    <li
      className={
        'border-line flex flex-col gap-2 border-t px-4 py-3.5 first:border-t-0'
      }
      data-key={row.key}
      data-state={state}
      data-test={'review-content'}
    >
      <div className={'flex items-start justify-between gap-2'}>
        <div className={'min-w-0'}>
          <h3
            className={'text-[15px] leading-[22px] font-semibold'}
            lang={'en'}
          >
            {row.title_en ?? <Missing lang={absent(row, 'en') ? 'en' : null} />}
          </h3>

          <p className={'text-ink-muted text-sm leading-[22px]'} lang={'bn'}>
            {row.title_bn ?? <Missing lang={absent(row, 'bn') ? 'bn' : null} />}
          </p>
        </div>

        <span className={'flex flex-wrap justify-end gap-1'}>
          {absent(row, 'en') || absent(row, 'bn') ? (
            <span className={BADGE_QUIET}>
              {t(`review.oneLanguage.${absent(row, 'bn') ? 'en' : 'bn'}`)}
            </span>
          ) : null}

          <span className={badge}>
            {Icon ? <Icon {...ICON} className={'size-3.5'} /> : null}
            {t(`review.states.${state}`)}
          </span>
        </span>
      </div>

      <p className={'text-ink-muted text-xs leading-4 font-medium'}>
        {/* A Set, because a topic and its office often share a name, such as Library */}
        {[
          ...new Set([
            t(`review.kinds.${row.kind}`),
            row.topic ? t(`topics.${row.topic}`) : null,
            row.office,
            row.knowledge_sources
              ? row.source_page
                ? t('review.sourcePage', {
                    name: row.knowledge_sources.name,
                    page: row.source_page,
                  })
                : row.knowledge_sources.name
              : null,
            row.edited_at ? t('review.edited') : null,
          ]),
        ]
          .filter(Boolean)
          .join(' · ')}
      </p>

      <details className={'group'}>
        <summary
          className={cn(
            LINK,
            'cursor-pointer list-none [&::-webkit-details-marker]:hidden',
          )}
        >
          {t('review.readBoth')}
          <ChevronDown
            {...ICON}
            className={'size-4 transition-transform group-open:rotate-180'}
          />
        </summary>

        <div className={'flex flex-col gap-3 pt-1'}>
          <div className={'grid gap-3 sm:grid-cols-2'}>
            <Side absent={absent(row, 'en')} body={row.body_en} lang={'en'} />
            <Side absent={absent(row, 'bn')} body={row.body_bn} lang={'bn'} />
          </div>

          {row.contact ? (
            <p className={HINT}>
              {t('knowledge.contact')}: {row.contact}
            </p>
          ) : null}

          {row.source_url ? (
            <a
              className={cn(LINK, 'wrap-anywhere')}
              href={row.source_url}
              rel={'noreferrer'}
              target={'_blank'}
            >
              {t('knowledge.source')}: {row.source_url}
            </a>
          ) : null}
        </div>
      </details>

      <div className={'flex flex-wrap gap-2'}>
        <button
          className={cn(BUTTON_SECONDARY, SMALL)}
          data-test={'review-edit'}
          disabled={busy}
          onClick={() => setEditing(true)}
          type={'button'}
        >
          <Pencil {...ICON} className={'size-4'} />
          {t('review.edit')}
        </button>

        {state !== 'approved' ? (
          <button
            className={cn(BUTTON_PRIMARY, SMALL)}
            data-test={'review-approve'}
            disabled={busy}
            onClick={() => approve.execute({ key: row.key })}
            type={'button'}
          >
            <Check {...ICON} className={'size-4'} />
            {t('review.approve')}
          </button>
        ) : null}

        {state !== 'rejected' ? (
          <button
            className={cn(BUTTON_GHOST, SMALL)}
            data-test={'review-reject'}
            disabled={busy}
            onClick={() => reject.execute({ key: row.key })}
            type={'button'}
          >
            {t('review.reject')}
          </button>
        ) : null}
      </div>

      <Sheet
        closeLabel={t('review.cancel')}
        onClose={() => setEditing(false)}
        open={editing}
        title={t('review.edit')}
      >
        <EditForm
          busy={busy}
          row={row}
          onSave={(values) => edit.execute(values)}
        />
      </Sheet>
    </li>
  );
}

function Missing({ lang = null }: { lang?: 'en' | 'bn' | null }) {
  const t = useTranslations('askMu.review');

  // A language left out on purpose is a note; half of one is a mistake to fix
  return lang ? (
    <span className={'text-ink-muted text-sm font-normal'}>
      {t(`noLanguage.${lang}`)}
    </span>
  ) : (
    <span className={'text-stamp-ink'}>{t('missing')}</span>
  );
}

function Side({
  body,
  lang,
  absent: none,
}: {
  body: string | null;
  lang: 'en' | 'bn';
  absent: boolean;
}) {
  const t = useTranslations('askMu');

  return (
    <div
      className={
        'bg-surface-sunken flex min-w-0 flex-col gap-1 rounded-[8px] p-3'
      }
      lang={lang}
    >
      <span className={'text-ink-muted text-xs leading-4 font-semibold'}>
        {t(`knowledge.languages.${lang}`)}
      </span>

      <p className={'text-sm leading-[22px] break-words whitespace-pre-line'}>
        {body ?? <Missing lang={none ? lang : null} />}
      </p>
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
}: {
  row: ReviewRow;
  busy: boolean;
  onSave: (values: EditValues) => void;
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
      <p className={HINT}>
        {t('editHint')} {t('editOneLanguage')}
      </p>

      <Field id={`${id}-title-en`} label={t('titleEn')}>
        <input
          className={INPUT}
          defaultValue={row.title_en ?? ''}
          id={`${id}-title-en`}
          maxLength={300}
          name={'titleEn'}
        />
      </Field>

      <Field id={`${id}-title-bn`} label={t('titleBn')}>
        <input
          className={INPUT}
          defaultValue={row.title_bn ?? ''}
          id={`${id}-title-bn`}
          lang={'bn'}
          maxLength={300}
          name={'titleBn'}
        />
      </Field>

      <Field id={`${id}-body-en`} label={t('bodyEn')}>
        <textarea
          className={TEXTAREA}
          data-test={'review-body-en'}
          defaultValue={row.body_en ?? ''}
          id={`${id}-body-en`}
          maxLength={5000}
          name={'bodyEn'}
          rows={6}
        />
      </Field>

      <Field id={`${id}-body-bn`} label={t('bodyBn')}>
        <textarea
          className={TEXTAREA}
          defaultValue={row.body_bn ?? ''}
          id={`${id}-body-bn`}
          lang={'bn'}
          maxLength={5000}
          name={'bodyBn'}
          rows={6}
        />
      </Field>

      <Field id={`${id}-contact`} label={t('contact')}>
        <input
          className={INPUT}
          defaultValue={row.contact ?? ''}
          id={`${id}-contact`}
          maxLength={300}
          name={'contact'}
        />
      </Field>

      <button
        className={BUTTON_PRIMARY}
        data-test={'review-save'}
        disabled={busy}
        type={'submit'}
      >
        {t('save')}
      </button>
    </form>
  );
}
