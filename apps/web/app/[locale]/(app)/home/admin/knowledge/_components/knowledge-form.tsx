'use client';

import { useId, useState } from 'react';

import { useRouter } from 'next/navigation';

import {
  Check,
  ExternalLink,
  FileText,
  Globe,
  PenLine,
  RefreshCw,
  Send,
  Settings,
  SquarePen,
  TriangleAlert,
  X,
} from 'lucide-react';
import { useFormatter, useTranslations } from 'next-intl';
import { useAction } from 'next-safe-action/hooks';

import { Link } from '@kit/i18n/navigation';
import { useSupabase } from '@kit/supabase/hooks/use-supabase';
import { toast } from '@kit/ui/sonner';
import { cn } from '@kit/ui/utils';

import { DoelLottie } from '~/components/doel';
import pathsConfig from '~/config/paths.config';
import { Database } from '~/lib/database.types';

import { Sheet } from '../../../../_components/sheet';
import {
  BADGE_PENDING,
  BADGE_QUIET,
  BADGE_REJECTED,
  BADGE_SUCCESS,
  BADGE_UNVERIFIED,
  BUTTON_DANGER,
  BUTTON_GHOST,
  BUTTON_PRIMARY,
  BUTTON_SECONDARY,
  Banner,
  CARD,
  EYEBROW,
  EmptyState,
  Facts,
  Field,
  HINT,
  ICON,
  INITIALS,
  INPUT,
  LIST,
  ROW,
  ROW_LINK,
  ROW_SUB,
  ROW_TITLE,
  TEXTAREA,
} from '../../../../_components/ui';
import {
  BUCKET,
  Caught,
  MAX_FILE_BYTES,
  Part,
  PartState,
  ReadResult,
} from '../_lib/knowledge.schema';
import {
  addKnowledgeAction,
  discardUploadAction,
  readKnowledgeAction,
  removeKnowledgeAction,
} from '../_lib/server/server-actions';

export type Source =
  Database['public']['Functions']['ask_mu_knowledge_sources']['Returns'][number];

type Mode = 'pdf' | 'link' | 'text';
type Preview = Extract<ReadResult, { caught: null }>;

const MODES: Mode[] = ['pdf', 'link', 'text'];
const KIND_ICON = { pdf: FileText, page: Globe, telegram: Send, text: PenLine };
// A part this short (a contents line, a page number) starts unticked
const SHORT = 40;
const SEGMENT =
  'text-ink-muted aria-pressed:bg-surface-raised aria-pressed:text-ink aria-pressed:shadow-elev-1 min-h-8 flex-1 rounded-full px-3 text-[13px] leading-[18px] font-semibold';
const STATE_BADGE: Record<PartState, string> = {
  same: BADGE_QUIET,
  changed: BADGE_UNVERIFIED,
  new: BADGE_SUCCESS,
  gone: BADGE_REJECTED,
};
// Read but not sent: these lead back to pasting the text
const PASTE_INSTEAD: Caught[] = ['bijoy', 'scan', 'unreadable'];

export function KnowledgeForm({
  auto,
  filesUrl,
  sources,
  userId,
  startMode = 'pdf',
}: {
  auto: boolean;
  filesUrl: string;
  sources: Source[];
  userId: string;
  // Questions' "None fits: write a new answer" opens on Text (Batch 19c)
  startMode?: Mode;
}) {
  const t = useTranslations('askMu.addKnowledge');
  const tAll = useTranslations('askMu');
  const format = useFormatter();
  const router = useRouter();
  const client = useSupabase();
  const id = useId();

  const [mode, setMode] = useState<Mode>(startMode);
  // A new version of this source, or null for a new one
  const [replacing, setReplacing] = useState<Source | null>(null);
  const [reading, setReading] = useState<string | null>(null);
  const [result, setResult] = useState<ReadResult | null>(null);
  const [off, setOff] = useState<Set<number>>(new Set());
  const [fileError, setFileError] = useState<string | null>(null);
  const [opened, setOpened] = useState<Source | null>(null);
  const [removing, setRemoving] = useState<Source | null>(null);

  const onError = ({ error }: { error: { serverError?: string } }) => {
    setReading(null);
    const code = error.serverError?.startsWith('ask_mu_')
      ? error.serverError
      : 'ask_mu_unknown';

    toast.error(tAll(`errors.${code}`));
  };

  const read = useAction(readKnowledgeAction, {
    onError,
    onSuccess: ({ data }) => {
      setReading(null);
      setResult(data ?? null);
      setOff(
        new Set(
          data?.caught === null
            ? data.parts.flatMap((part, i) =>
                part.body.length < SHORT ? [i] : [],
              )
            : [],
        ),
      );
    },
  });

  const add = useAction(addKnowledgeAction, {
    onError,
    onSuccess: ({ data }) => {
      if (data) {
        toast.success(
          replacing
            ? t('versionDone', {
                same: data.same,
                changed: data.changed,
                new: data.new,
                gone: data.gone,
              })
            : t(data.approved ? 'sentAuto' : 'sent', { count: data.new }),
        );

        if (!data.searchable) {
          toast.info(t('notSearchable'));
        }
      }

      startOver();
      router.refresh();
    },
  });

  const remove = useAction(removeKnowledgeAction, {
    onError,
    onSuccess: () => {
      setRemoving(null);
      toast.success(t('removed'));
      router.refresh();
    },
  });

  const discard = useAction(discardUploadAction);

  const startOver = () => {
    setResult(null);
    setReplacing(null);
    setOff(new Set());
  };

  const cancel = () => {
    if (result?.caught === null && result.source.path) {
      // ponytail: a tab closed before Send or Cancel leaves its upload in storage
      discard.execute({ path: result.source.path });
    }

    startOver();
  };

  const choosePdf = async (file: File | undefined) => {
    setFileError(null);

    if (!file) {
      return;
    }

    if (file.type !== 'application/pdf') {
      return setFileError(t('fileType'));
    }

    if (file.size > MAX_FILE_BYTES) {
      return setFileError(t('fileSize'));
    }

    setReading(file.name);

    // Files go straight to storage: server actions cap the request size far below 10 MB
    const path = `${userId}/${crypto.randomUUID()}.pdf`;
    const { error } = await client.storage
      .from(BUCKET)
      .upload(path, file, { contentType: 'application/pdf' });

    if (error) {
      setReading(null);
      return setFileError(t('fileUpload'));
    }

    read.execute({
      kind: 'pdf',
      path,
      name: file.name.slice(0, 200),
      source: replacing?.id ?? null,
    });
  };

  const readLink = (url: string, source: Source | null) => {
    setReading(url.replace(/^https:\/\//, ''));
    read.execute({ kind: 'link', url, source: source?.id ?? null });
  };

  const openVersion = (source: Source) => {
    setOpened(null);
    setResult(null);
    setReplacing(source);

    if ((source.kind === 'page' || source.kind === 'telegram') && source.url) {
      return readLink(source.url, source);
    }

    setMode(source.kind === 'pdf' ? 'pdf' : 'text');
  };

  const side = reading !== null || result !== null;

  const pick = (
    <div className={cn('flex flex-col gap-3.5', side && 'max-lg:hidden')}>
      {replacing ? (
        <Banner icon={<RefreshCw {...ICON} />} tone={'info'}>
          <span className={'flex items-start justify-between gap-2'}>
            {t('versionOf', { name: replacing.name })}
            <button
              aria-label={t('cancel')}
              className={'text-ink-muted -m-1 p-1'}
              onClick={startOver}
              type={'button'}
            >
              <X {...ICON} className={'size-4'} />
            </button>
          </span>
        </Banner>
      ) : null}

      <div
        aria-label={t('modesLabel')}
        className={'bg-surface-sunken flex rounded-full p-[3px]'}
        role={'group'}
      >
        {MODES.map((item) => (
          <button
            aria-pressed={mode === item}
            className={SEGMENT}
            data-test={`knowledge-mode-${item}`}
            disabled={
              side ||
              (replacing !== null && replacing.kind !== 'pdf' && item === 'pdf')
            }
            key={item}
            onClick={() => setMode(item)}
            type={'button'}
          >
            {t(`modes.${item}`)}
          </button>
        ))}
      </div>

      {mode === 'pdf' ? (
        <div className={'flex flex-col gap-1.5'}>
          <label
            className={
              'border-line-strong bg-surface-raised text-ink-muted flex cursor-pointer items-center gap-3 rounded-[12px] border border-dashed p-4 text-sm leading-[22px] active:scale-[.99] has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-[var(--ring)]'
            }
          >
            <FileText {...ICON} className={'text-ink size-5 shrink-0'} />
            <span>
              <b className={'text-ink block font-semibold'}>{t('choosePdf')}</b>
              {t('pdfHint')}
            </span>
            <input
              accept={'application/pdf'}
              className={'sr-only'}
              data-test={'knowledge-file'}
              disabled={side}
              id={`${id}-file`}
              onChange={(event) => {
                void choosePdf(event.target.files?.[0]);
                event.target.value = '';
              }}
              type={'file'}
            />
          </label>

          {fileError ? (
            <span
              className={
                'text-stamp-ink text-[13px] leading-[18px] font-medium'
              }
              role={'alert'}
            >
              {fileError}
            </span>
          ) : null}
        </div>
      ) : null}

      {mode === 'link' ? (
        <form
          className={'flex flex-col gap-3.5'}
          onSubmit={(event) => {
            event.preventDefault();
            const url = String(
              new FormData(event.currentTarget).get('url') ?? '',
            );
            readLink(url.trim(), replacing);
          }}
        >
          <Field hint={t('linkHint')} id={`${id}-link`} label={t('link')}>
            <input
              className={INPUT}
              data-test={'knowledge-link'}
              id={`${id}-link`}
              inputMode={'url'}
              maxLength={2000}
              name={'url'}
              placeholder={'https://'}
              required
              type={'url'}
            />
          </Field>

          <button
            className={BUTTON_PRIMARY}
            data-test={'knowledge-read'}
            disabled={side}
            type={'submit'}
          >
            {t('read')}
          </button>
        </form>
      ) : null}

      {mode === 'text' ? (
        <form
          className={'flex flex-col gap-3.5'}
          onSubmit={(event) => {
            event.preventDefault();
            const form = new FormData(event.currentTarget);
            const value = (name: string) => String(form.get(name) ?? '').trim();
            setReading(value('title'));
            read.execute({
              kind: 'text',
              title: value('title'),
              body: value('body'),
              note: value('note'),
              source: replacing?.id ?? null,
            });
          }}
        >
          <Field id={`${id}-title`} label={t('textTitle')}>
            <input
              className={INPUT}
              data-test={'knowledge-text-title'}
              id={`${id}-title`}
              maxLength={300}
              name={'title'}
              required
            />
          </Field>

          <Field id={`${id}-body`} label={t('textBody')}>
            <textarea
              className={TEXTAREA}
              data-test={'knowledge-text-body'}
              id={`${id}-body`}
              maxLength={5000}
              name={'body'}
              required
              rows={6}
            />
          </Field>

          <Field
            hint={t('textSourceHint')}
            id={`${id}-note`}
            label={t('textSource')}
          >
            <input
              className={INPUT}
              data-test={'knowledge-text-note'}
              defaultValue={replacing?.kind === 'text' ? replacing.name : ''}
              id={`${id}-note`}
              maxLength={300}
              name={'note'}
            />
          </Field>

          <button
            className={BUTTON_PRIMARY}
            data-test={'knowledge-make-parts'}
            disabled={side}
            type={'submit'}
          >
            {t('makeParts')}
          </button>
        </form>
      ) : null}

      <h2 className={EYEBROW}>{t('added')}</h2>

      {sources.length ? (
        <ul className={LIST}>
          {sources.map((source) => {
            const Icon =
              KIND_ICON[source.kind as keyof typeof KIND_ICON] ?? FileText;

            return (
              <li className={'contents'} key={source.id}>
                <button
                  className={cn(ROW_LINK, 'w-full text-left')}
                  data-name={source.name}
                  data-test={'knowledge-source'}
                  onClick={() => setOpened(source)}
                  type={'button'}
                >
                  <span aria-hidden className={INITIALS}>
                    <Icon {...ICON} className={'size-5'} />
                  </span>

                  <span className={'min-w-0 flex-1'}>
                    <span className={cn(ROW_TITLE, 'block wrap-anywhere')}>
                      {source.name}
                    </span>
                    <span className={cn(ROW_SUB, 'block')}>
                      {[
                        t('parts', { count: source.parts }),
                        languagesLabel(source.languages),
                        format.dateTime(new Date(source.updated_at), {
                          dateStyle: 'long',
                        }),
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </span>
                    <span className={'mt-1 block sm:hidden'}>
                      <WaitingBadge source={source} />
                    </span>
                  </span>

                  <span className={'max-sm:hidden'}>
                    <WaitingBadge source={source} />
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className={HINT}>{t('none')}</p>
      )}
    </div>
  );

  function languagesLabel(languages: string[]) {
    if (languages.length === 2) {
      return t('languages.both');
    }

    return languages[0] === 'en' || languages[0] === 'bn'
      ? t(`languages.${languages[0]}`)
      : null;
  }

  let outcome: React.ReactNode = null;

  if (reading !== null) {
    outcome = (
      <section
        className={cn(
          CARD,
          'flex flex-col items-center gap-2 px-6 py-8 text-center',
        )}
        data-test={'knowledge-reading'}
      >
        <span
          className={
            'bg-mascot-plate grid size-[104px] place-items-center rounded-full'
          }
        >
          <DoelLottie className={'size-[88px]'} mood={'think'} />
        </span>
        <h2 className={'text-lg leading-[26px] font-semibold wrap-anywhere'}>
          {t('reading', { name: reading })}
        </h2>
        <p className={'text-ink-muted text-sm leading-[22px]'}>
          {t('readingSub')}
        </p>
      </section>
    );
  } else if (result?.caught) {
    const caught = result.caught;

    outcome = (
      <section
        className={CARD}
        data-caught={caught}
        data-test={'knowledge-caught'}
      >
        <EmptyState
          text={t(`caught.${caught}.text`)}
          title={t(`caught.${caught}.title`)}
        >
          <div className={'flex w-full flex-col gap-2'}>
            {PASTE_INSTEAD.includes(caught) ? (
              <button
                className={BUTTON_PRIMARY}
                onClick={() => {
                  setResult(null);
                  setMode('text');
                }}
                type={'button'}
              >
                <PenLine {...ICON} className={'size-5'} />
                {t('pasteInstead')}
              </button>
            ) : null}

            <button
              className={BUTTON_GHOST}
              onClick={() => setResult(null)}
              type={'button'}
            >
              {t('tryAnother')}
            </button>
          </div>
        </EmptyState>
      </section>
    );
  } else if (result) {
    outcome = (
      <PreviewList
        auto={auto}
        busy={add.isPending}
        off={off}
        onCancel={cancel}
        onSend={(parts) =>
          add.execute({
            source: replacing?.id ?? null,
            kind: result.source.kind,
            name: result.source.name,
            url: result.source.url,
            path: result.source.path,
            parts,
          })
        }
        onToggle={(index) =>
          setOff((now) => {
            const next = new Set(now);

            if (!next.delete(index)) {
              next.add(index);
            }

            return next;
          })
        }
        preview={result}
        replacing={replacing}
      />
    );
  }

  return (
    <>
      <div
        className={cn(
          'grid gap-6',
          // The usual width until there is a result to show beside the form
          side
            ? 'lg:grid-cols-2 lg:items-start'
            : 'mx-auto w-full max-w-[696px]',
        )}
      >
        {pick}
        {outcome ? (
          <div className={'flex min-w-0 flex-col gap-3.5'}>{outcome}</div>
        ) : null}
      </div>

      <Sheet
        closeLabel={t('cancel')}
        data-test={'knowledge-source-sheet'}
        onClose={() => setOpened(null)}
        open={opened !== null}
        title={opened?.name ?? ''}
      >
        {opened ? (
          <div className={'flex flex-col gap-3'}>
            <p className={HINT}>
              {t('addedBy', {
                name: opened.added_by ?? '—',
                date: format.dateTime(new Date(opened.updated_at), {
                  dateStyle: 'long',
                  timeStyle: 'short',
                }),
              })}
            </p>

            <Facts
              items={[
                {
                  label: t('answers'),
                  value: t('parts', { count: opened.parts }),
                },
                {
                  label: t('language'),
                  value: languagesLabel(opened.languages) ?? '—',
                },
                {
                  label: t('review'),
                  value: opened.waiting
                    ? t('waiting', { count: opened.waiting })
                    : t('allApproved'),
                },
              ]}
            />

            <button
              className={BUTTON_PRIMARY}
              data-test={'knowledge-new-version'}
              onClick={() => openVersion(opened)}
              type={'button'}
            >
              <RefreshCw {...ICON} className={'size-5'} />
              {opened.kind === 'pdf' || opened.kind === 'text'
                ? t('newVersion')
                : t('readAgain')}
            </button>

            {opened.file_path || opened.url ? (
              <a
                className={BUTTON_SECONDARY}
                href={
                  opened.file_path
                    ? `${filesUrl}${opened.file_path}`
                    : (opened.url ?? '')
                }
                rel={'noopener noreferrer'}
                target={'_blank'}
              >
                <ExternalLink {...ICON} className={'size-5'} />
                {t('openOriginal')}
              </a>
            ) : null}

            <Link className={BUTTON_SECONDARY} href={pathsConfig.app.review}>
              <SquarePen {...ICON} className={'size-5'} />
              {t('seeReview')}
            </Link>

            <button
              className={cn(BUTTON_GHOST, 'text-stamp-ink')}
              data-test={'knowledge-remove'}
              onClick={() => {
                setRemoving(opened);
                setOpened(null);
              }}
              type={'button'}
            >
              <X {...ICON} className={'size-5'} />
              {t('remove')}
            </button>
          </div>
        ) : null}
      </Sheet>

      <Sheet
        closeLabel={t('cancel')}
        onClose={() => setRemoving(null)}
        open={removing !== null}
        title={removing ? t('removeTitle', { name: removing.name }) : ''}
      >
        {removing ? (
          <div className={'flex flex-col gap-3'}>
            <p className={'text-sm leading-[22px]'}>
              {t('removeText', { count: Number(removing.parts) })}
            </p>

            <button
              className={BUTTON_DANGER}
              data-test={'knowledge-remove-confirm'}
              disabled={remove.isPending}
              onClick={() => remove.execute({ id: removing.id })}
              type={'button'}
            >
              {t('removeButton')}
            </button>

            <button
              className={BUTTON_GHOST}
              onClick={() => setRemoving(null)}
              type={'button'}
            >
              {t('cancel')}
            </button>
          </div>
        ) : null}
      </Sheet>
    </>
  );
}

function PreviewList({
  preview,
  replacing,
  auto,
  off,
  busy,
  onToggle,
  onSend,
  onCancel,
}: {
  preview: Preview;
  replacing: Source | null;
  auto: boolean;
  off: Set<number>;
  busy: boolean;
  onToggle: (index: number) => void;
  onSend: (parts: Part[]) => void;
  onCancel: () => void;
}) {
  const t = useTranslations('askMu.addKnowledge');
  const format = useFormatter();
  const Icon = KIND_ICON[preview.source.kind];
  const chosen = preview.parts.filter((_, i) => !off.has(i));
  const languages = [...new Set(preview.parts.map((part) => part.lang))];
  const count = (state: PartState) =>
    state === 'gone'
      ? preview.gone.length
      : preview.parts.filter((part) => part.state === state).length;

  return (
    <>
      <section className={cn(CARD, 'flex items-center gap-3 p-4')}>
        <span aria-hidden className={INITIALS}>
          <Icon {...ICON} className={'size-5'} />
        </span>
        <span className={'min-w-0'}>
          <span className={cn(ROW_TITLE, 'block wrap-anywhere')}>
            {preview.source.name}
          </span>
          <span className={cn(ROW_SUB, 'block')}>
            {[
              preview.pages ? t('pages', { count: preview.pages }) : null,
              languages.length === 2
                ? t('languages.both')
                : t(`languages.${languages[0]}`),
            ]
              .filter(Boolean)
              .join(' · ')}
          </span>
        </span>
      </section>

      <h2 className={'mt-1 text-[17px] leading-6 font-semibold'}>
        {t('found', { count: preview.parts.length })}
      </h2>
      <p className={HINT}>{t('foundSub')}</p>

      {preview.cut ? (
        <Banner icon={<TriangleAlert {...ICON} />} tone={'warn'}>
          {t('cut', { count: preview.parts.length })}
        </Banner>
      ) : null}

      {replacing ? (
        <Banner
          icon={<RefreshCw {...ICON} />}
          tone={'info'}
          data-test={'knowledge-compare'}
        >
          <b className={'font-semibold'}>
            {`${t('compare', {
              date: format.dateTime(new Date(replacing.updated_at), {
                dateStyle: 'long',
              }),
            })}.`}
          </b>{' '}
          {(['same', 'changed', 'new', 'gone'] as const)
            .map(
              (state) => `${format.number(count(state))} ${t(`sum.${state}`)}`,
            )
            .join(' · ')}
        </Banner>
      ) : null}

      {auto ? (
        <Banner icon={<Settings {...ICON} />} tone={'warn'}>
          {t('autoLine')}
        </Banner>
      ) : null}

      <ul className={LIST}>
        {preview.parts.map((part, index) => {
          const isOff = off.has(index);

          return (
            <li className={'contents'} key={index}>
              <label
                className={cn(ROW, 'cursor-pointer items-start py-3')}
                data-state={part.state}
                data-test={'knowledge-part'}
              >
                <input
                  checked={!isOff}
                  className={'accent-brand mt-0.5 size-5 shrink-0'}
                  onChange={() => onToggle(index)}
                  type={'checkbox'}
                />

                <span className={'flex min-w-0 flex-1 flex-col gap-0.5'}>
                  <span className={'flex items-start justify-between gap-2'}>
                    <span
                      className={cn(
                        ROW_TITLE,
                        'wrap-anywhere',
                        isOff && 'opacity-50',
                      )}
                      lang={part.lang}
                    >
                      {part.title}
                    </span>
                    {replacing ? (
                      <span className={STATE_BADGE[part.state]}>
                        {t(`states.${part.state}`)}
                      </span>
                    ) : null}
                  </span>

                  <span
                    className={cn(
                      'text-ink-muted line-clamp-3 text-sm leading-[21px] wrap-anywhere',
                      isOff && 'opacity-50',
                    )}
                    lang={part.lang}
                  >
                    {part.body}
                  </span>

                  <span className={HINT}>
                    {[
                      part.page ? t('page', { page: part.page }) : null,
                      t('chars', { count: part.body.length }),
                      part.body.length < SHORT ? t('tooShort') : null,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </span>
                </span>
              </label>
            </li>
          );
        })}

        {preview.gone.map((title) => (
          <li
            className={cn(ROW, 'py-3')}
            data-state={'gone'}
            data-test={'knowledge-part'}
            key={`gone-${title}`}
          >
            <X {...ICON} className={'text-ink-muted size-5 shrink-0'} />
            <span
              className={cn(
                ROW_TITLE,
                'text-ink-muted min-w-0 flex-1 wrap-anywhere line-through',
              )}
            >
              {title}
            </span>
            <span className={STATE_BADGE.gone}>{t('states.gone')}</span>
          </li>
        ))}
      </ul>

      <button
        className={BUTTON_PRIMARY}
        data-test={'knowledge-send'}
        disabled={busy || chosen.length === 0}
        onClick={() =>
          onSend(
            chosen.map(({ title, body, lang, page }) => ({
              title,
              body,
              lang,
              page,
            })),
          )
        }
        type={'button'}
      >
        <Check {...ICON} className={'size-5'} />
        {replacing
          ? t('replace')
          : auto
            ? t('sendAuto', { count: chosen.length })
            : t('send', { count: chosen.length })}
      </button>

      <button
        className={BUTTON_GHOST}
        disabled={busy}
        onClick={onCancel}
        type={'button'}
      >
        {t('cancel')}
      </button>
    </>
  );
}

function WaitingBadge({ source }: { source: Source }) {
  const t = useTranslations('askMu.addKnowledge');

  return source.waiting ? (
    <span className={BADGE_PENDING}>
      {t('waiting', { count: source.waiting })}
    </span>
  ) : (
    <span className={BADGE_SUCCESS}>
      <Check {...ICON} className={'size-3.5'} />
      {t('allApproved')}
    </span>
  );
}
