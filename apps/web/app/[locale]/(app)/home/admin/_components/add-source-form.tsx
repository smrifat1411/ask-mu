'use client';

import { useEffect, useId, useState } from 'react';

import { useRouter } from 'next/navigation';

import {
  Check,
  Globe,
  RefreshCw,
  Rss,
  Send,
  TriangleAlert,
} from 'lucide-react';
import { useFormatter, useTranslations } from 'next-intl';
import { useAction } from 'next-safe-action/hooks';

import { toast } from '@kit/ui/sonner';
import { cn } from '@kit/ui/utils';

import pathsConfig from '~/config/paths.config';

import {
  BUTTON_PRIMARY,
  BUTTON_SECONDARY,
  EYEBROW,
  Field,
  HINT,
  ICON,
  INPUT,
  LIST,
  ROW,
  ROW_SUB,
  ROW_TITLE,
  invalid,
} from '../../../_components/ui';
import {
  DEPARTMENTS,
  NOTICE_KINDS,
  SELECTOR_PARTS,
  SOURCE_EVERY,
  TRUSTS,
} from '../_lib/admin.schema';
import {
  addSourceAction,
  requestSourceTestAction,
  sourceTestAction,
} from '../_lib/server/server-actions';
import { Choice } from './source-controls';

type Kind = 'website' | 'feed' | 'telegram';
type NoticeKind = (typeof NOTICE_KINDS)[number];
type Selectors = Record<(typeof SELECTOR_PARTS)[number], string>;

type Found = {
  found?: number;
  kinds?: Record<NoticeKind, number>;
  rows?: [string, string | null, NoticeKind | null][];
  excerpt?: string | null;
  seconds?: number;
  title?: string;
  name?: string;
  status?: number;
};

type Test = {
  id: string;
  key: string;
  waiting: boolean;
  state: string | null;
  result: Found | null;
  error: string | null;
};

// The university's listing layout has a reader built in; any other site's listing is read
// with selectors. Only the university's own site may be Official (the database agrees).
const MU_LISTING =
  /^https:\/\/metrouni\.edu\.bd\/sites\/[a-z0-9_-]+\/announcement\/*$/i;
const MU_SITE = /^https:\/\/metrouni\.edu\.bd\//i;

const NO_SELECTORS: Selectors = { link: '', title: '', date: '', body: '' };

type Request = {
  kind: 'website' | 'telegram';
  address: string;
  reader?: 'listing' | 'feed';
  selectors?: Partial<Selectors>;
};

// What a test read; a change to any of it means testing again
const keyOf = (request: Request) =>
  JSON.stringify([
    request.kind,
    request.reader ?? null,
    request.address.trim().replace(/\/+$/, ''),
    request.selectors ?? null,
  ]);

/**
 * Add a source: the kind, the address, a test the collector runs (or the monitor, for a
 * channel), then Save. Save stays off until a test of these exact fields has passed; the
 * database checks the same thing, so the form is only a convenience.
 */
export function AddSourceForm() {
  const t = useTranslations('askMu');
  const format = useFormatter();
  const router = useRouter();
  const nameId = useId();
  const addressId = useId();
  const deptId = useId();
  const selectorId = useId();

  const [kind, setKind] = useState<Kind>('website');
  const [name, setName] = useState('');
  const [address, setAddress] = useState('');
  const [selectors, setSelectors] = useState<Selectors>(NO_SELECTORS);
  const [kinds, setKinds] = useState<NoticeKind[]>([...NOTICE_KINDS]);
  const [trust, setTrust] = useState<(typeof TRUSTS)[number]>('official');
  const [department, setDepartment] = useState<
    (typeof DEPARTMENTS)[number] | null
  >(null);
  const [every, setEvery] = useState<number>(15);
  const [test, setTest] = useState<Test | null>(null);
  const [nameError, setNameError] = useState<string | null>(null);

  const clean = address.trim();
  const reader =
    kind === 'telegram'
      ? null
      : kind === 'feed'
        ? 'feed'
        : MU_LISTING.test(clean)
          ? 'mu'
          : 'selectors';
  const officialOk = kind === 'telegram' || MU_SITE.test(clean);
  const label = officialOk ? trust : 'unverified';

  const request: Request = {
    kind: kind === 'telegram' ? 'telegram' : 'website',
    address,
    reader:
      kind === 'feed' ? 'feed' : kind === 'website' ? 'listing' : undefined,
    selectors: reader === 'selectors' ? selectors : undefined,
  };

  const fail = ({ error }: { error: { serverError?: string } }) =>
    toast.error(t(`errors.${error.serverError ?? 'ask_mu_unknown'}`));

  const poll = useAction(sourceTestAction, {
    onError: fail,
    onSuccess: ({ data }) =>
      setTest((current) =>
        current && data
          ? {
              ...current,
              waiting: Boolean(data.waiting),
              state: data.state,
              result: data.result as Found | null,
              error: data.error,
            }
          : current,
      ),
  });

  const ask = useAction(requestSourceTestAction, {
    onError: fail,
    onSuccess: ({ data, input }) => {
      if (data?.id) {
        setTest({
          id: data.id,
          key: keyOf(input),
          waiting: true,
          state: null,
          result: null,
          error: null,
        });
      }
    },
  });

  const save = useAction(addSourceAction, {
    onError: ({ error }) => {
      const code = error.serverError ?? 'ask_mu_unknown';

      if (code === 'ask_mu_source_name_taken') {
        setNameError(t(`errors.${code}`));
      } else {
        toast.error(t(`errors.${code}`));
      }
    },
    onSuccess: () => {
      toast.success(
        t(kind === 'telegram' ? 'admin.addedChannel' : 'admin.addedSource'),
      );
      router.push(pathsConfig.app.adminSources);
    },
  });

  // The collector looks every 15 seconds; ask how the test went every 2
  const testId = test?.waiting ? test.id : null;
  const { execute: check } = poll;

  useEffect(() => {
    if (!testId) {
      return;
    }

    const timer = setInterval(() => check({ id: testId }), 2000);

    return () => clearInterval(timer);
  }, [testId, check]);

  const stale = Boolean(test && test.key !== keyOf(request));
  const ready =
    Boolean(test) &&
    !stale &&
    !test?.waiting &&
    (test?.state === 'ok' ||
      (test?.state === 'unchecked' && kind === 'telegram'));

  const choose = (next: Kind) => {
    setKind(next);
    setAddress('');
    setSelectors(NO_SELECTORS);
    setTest(null);
    setTrust(next === 'website' ? 'official' : 'unverified');
  };

  const submit = () => {
    const trimmed = name.trim();

    if (trimmed.length < 3 || trimmed.length > 60) {
      setNameError(t('errors.sourceName'));

      return;
    }

    if (test) {
      save.execute({
        test: test.id,
        name: trimmed,
        trust: label,
        department,
        kinds: reader === 'mu' ? kinds : [],
        every: kind === 'telegram' ? null : every,
      });
    }
  };

  const result = test?.result;
  const kept = kinds.reduce((sum, k) => sum + (result?.kinds?.[k] ?? 0), 0);
  const found = result?.found ?? 0;

  const outcome = !test ? (
    <p className={HINT}>{t('admin.testFirst')}</p>
  ) : test.waiting ? (
    <p
      className={cn(HINT, 'text-ink flex items-center gap-2')}
      data-test={'source-testing'}
      role={'status'}
    >
      <RefreshCw
        {...ICON}
        className={'size-4 shrink-0 motion-safe:animate-spin'}
      />
      {t(kind === 'telegram' ? 'admin.testingChannel' : 'admin.testing')}
    </p>
  ) : (
    <>
      <div
        className={cn(
          'flex items-start gap-2 rounded-[8px] px-3 py-2.5 text-sm leading-[22px]',
          test.state === 'ok'
            ? 'bg-success-surface text-success'
            : 'bg-unverified-surface text-unverified',
        )}
        data-state={test.state}
        data-test={'source-test-result'}
        role={'status'}
      >
        {test.state === 'ok' ? (
          <Check {...ICON} className={'mt-0.5 size-5 shrink-0'} />
        ) : (
          <TriangleAlert {...ICON} className={'mt-0.5 size-5 shrink-0'} />
        )}

        <span>
          {test.state === 'unchecked' ? (
            t('admin.testUnchecked')
          ) : test.state !== 'ok' ? (
            test.error === 'ask_mu_test_status' ? (
              t('admin.testStatus', { status: result?.status ?? 0 })
            ) : (
              t(`errors.${test.error ?? 'ask_mu_unknown'}`, {
                name: result?.name ?? '',
              })
            )
          ) : kind === 'telegram' ? (
            t('admin.testChannelOk', { title: result?.title ?? address })
          ) : (
            <>
              <b className={'font-semibold'}>
                {reader === 'mu'
                  ? t('admin.testFound', { n: found, k: kept })
                  : reader === 'feed'
                    ? t('admin.testFoundFeed', { n: found })
                    : t('admin.testFoundAll', { n: found })}
              </b>
              <br />
              {t('admin.testHow', { s: result?.seconds ?? 0 })}
            </>
          )}
        </span>
      </div>

      {stale ? (
        <p className={HINT} data-test={'source-test-stale'}>
          {t('admin.testStale')}
        </p>
      ) : null}

      {test.state === 'ok' && result?.rows?.length ? (
        <>
          <h3 className={EYEBROW}>{t('admin.testFirstItems')}</h3>
          <ul className={LIST} data-test={'source-test-rows'}>
            {result.rows
              .filter(([, , k]) => !k || kinds.includes(k))
              .map(([title, date, k], index) => (
                <li className={ROW} key={`${title}${date}${index}`}>
                  <div className={'min-w-0 flex-1'}>
                    <p className={ROW_TITLE}>{title}</p>
                    <p className={ROW_SUB}>
                      {[
                        date
                          ? format.dateTime(new Date(date), {
                              dateStyle: 'medium',
                            })
                          : null,
                        k ? t(`admin.kindNames.${k}`) : null,
                        index === 0 ? result.excerpt : null,
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </p>
                  </div>
                </li>
              ))}
          </ul>
        </>
      ) : null}
    </>
  );

  return (
    <div className={'grid items-start gap-6 lg:grid-cols-2'}>
      <div className={'flex flex-col gap-5'}>
        <fieldset className={'m-0 flex flex-col gap-2 border-0 p-0'}>
          <legend className={cn(EYEBROW, 'mb-2')}>
            {t('admin.kindQuestion')}
          </legend>

          {(
            [
              ['website', Globe, 'admin.kindWebsite', 'admin.kindWebsiteSub'],
              ['feed', Rss, 'admin.kindFeed', 'admin.kindFeedSub'],
              ['telegram', Send, 'admin.kindTelegram', 'admin.kindTelegramSub'],
            ] as const
          ).map(([value, Icon, kindLabel, sub]) => (
            <label
              className={
                'border-line-strong bg-surface-raised has-[:checked]:border-brand has-[:checked]:bg-brand-soft has-[:focus-visible]:outline-ring flex min-h-14 cursor-pointer items-center gap-3 rounded-[14px] border px-3 py-2 has-[:checked]:shadow-[inset_0_0_0_1px_var(--brand)] has-[:focus-visible]:outline-2'
              }
              data-test={`source-kind-${value}`}
              key={value}
            >
              <input
                checked={kind === value}
                className={'sr-only'}
                name={'source-kind'}
                onChange={() => choose(value)}
                type={'radio'}
              />
              <Icon {...ICON} className={'size-5 shrink-0'} />
              <span className={'flex flex-col'}>
                <span className={'text-sm font-semibold'}>{t(kindLabel)}</span>
                <span className={HINT}>{t(sub)}</span>
              </span>
            </label>
          ))}
        </fieldset>

        <Field
          error={nameError}
          hint={t('admin.sourceNameHint')}
          id={nameId}
          label={t('admin.sourceName')}
        >
          <input
            autoComplete={'off'}
            className={INPUT}
            data-test={'source-name'}
            id={nameId}
            maxLength={60}
            onChange={(event) => {
              setNameError(null);
              setName(event.target.value);
            }}
            placeholder={t('admin.sourceNamePlaceholder')}
            value={name}
            {...invalid(nameId, nameError)}
          />
        </Field>

        <Field
          hint={t(
            kind === 'telegram'
              ? 'admin.channelHint'
              : 'admin.listingAddressHint',
          )}
          id={addressId}
          label={t(
            kind === 'telegram'
              ? 'admin.channel'
              : kind === 'feed'
                ? 'admin.feedAddress'
                : 'admin.listingAddress',
          )}
        >
          <input
            autoComplete={'off'}
            className={INPUT}
            data-test={'source-address'}
            id={addressId}
            inputMode={kind === 'telegram' ? 'text' : 'url'}
            maxLength={300}
            onChange={(event) => setAddress(event.target.value)}
            placeholder={
              kind === 'telegram'
                ? '@channel_name'
                : kind === 'feed'
                  ? 'https://example.org/feed'
                  : 'https://metrouni.edu.bd/sites/university/announcement'
            }
            spellCheck={false}
            type={kind === 'telegram' ? 'text' : 'url'}
            value={address}
          />
        </Field>

        {reader === 'mu' ? (
          <>
            <p className={cn(HINT, 'text-success flex items-center gap-2')}>
              <Check {...ICON} className={'size-4 shrink-0'} />
              {t('admin.readerBuiltIn')}
            </p>

            <fieldset className={'m-0 flex flex-col gap-2 border-0 p-0'}>
              <legend className={cn(EYEBROW, 'mb-2')}>
                {t('admin.kindsLabel')}
              </legend>
              {NOTICE_KINDS.map((k) => {
                const on = kinds.includes(k);

                return (
                  <label className={'flex items-center gap-3 text-sm'} key={k}>
                    <input
                      checked={on}
                      className={'accent-brand size-[22px]'}
                      disabled={on && kinds.length === 1}
                      onChange={() =>
                        setKinds(
                          on ? kinds.filter((x) => x !== k) : [...kinds, k],
                        )
                      }
                      type={'checkbox'}
                    />
                    {t(`admin.kindNames.${k}`)}
                  </label>
                );
              })}
            </fieldset>
          </>
        ) : reader === 'selectors' && clean ? (
          <fieldset
            className={'m-0 flex flex-col gap-3 border-0 p-0'}
            data-test={'source-selectors'}
          >
            <legend className={cn(EYEBROW, 'mb-2')}>
              {t('admin.readerSelectors')}
            </legend>
            <p className={HINT}>{t('admin.readerSelectorsHint')}</p>
            {SELECTOR_PARTS.map((part) => (
              <Field
                id={`${selectorId}-${part}`}
                key={part}
                label={t(`admin.selectorNames.${part}`)}
              >
                <input
                  autoComplete={'off'}
                  className={cn(INPUT, 'font-mono')}
                  data-test={`source-selector-${part}`}
                  id={`${selectorId}-${part}`}
                  maxLength={200}
                  onChange={(event) =>
                    setSelectors({ ...selectors, [part]: event.target.value })
                  }
                  placeholder={
                    {
                      link: 'ul.news a',
                      title: 'h1',
                      date: 'time',
                      body: 'article',
                    }[part]
                  }
                  spellCheck={false}
                  value={selectors[part]}
                />
              </Field>
            ))}
          </fieldset>
        ) : null}

        <fieldset className={'m-0 flex flex-col gap-2 border-0 p-0'}>
          <legend className={cn(EYEBROW, 'mb-2')}>
            {t('admin.trustLabel')}
          </legend>
          <Choice
            disabled={officialOk ? [] : ['official']}
            label={t('admin.trustLabel')}
            name={'source-trust'}
            onChange={setTrust}
            options={TRUSTS.map((value) => [
              value,
              t(
                value === 'official'
                  ? 'admin.trustOfficial'
                  : 'admin.trustUnverified',
              ),
            ])}
            value={label}
          />
          <p className={HINT}>
            {t(
              kind === 'telegram'
                ? 'admin.trustChannelHint'
                : officialOk
                  ? 'admin.trustSiteHint'
                  : 'admin.trustOtherHint',
            )}
          </p>
        </fieldset>

        <Field
          hint={t('admin.departmentHint')}
          id={deptId}
          label={t('admin.departmentOptional')}
        >
          <select
            className={INPUT}
            id={deptId}
            onChange={(event) =>
              setDepartment(
                (event.target.value as (typeof DEPARTMENTS)[number]) || null,
              )
            }
            value={department ?? ''}
          >
            <option value={''}>{t('admin.anyDepartment')}</option>
            {DEPARTMENTS.map((value) => (
              <option key={value} value={value}>
                {t(`departments.${value}`)}
              </option>
            ))}
          </select>
        </Field>

        {kind === 'telegram' ? null : (
          <fieldset className={'m-0 flex flex-col gap-2 border-0 p-0'}>
            <legend className={cn(EYEBROW, 'mb-2')}>
              {t('admin.howOften')}
            </legend>
            <Choice
              label={t('admin.howOften')}
              name={'source-every'}
              onChange={setEvery}
              options={SOURCE_EVERY.map((value) => [
                value,
                t('admin.minutes', { n: value }),
              ])}
              value={every}
            />
          </fieldset>
        )}
      </div>

      <div className={'flex flex-col gap-3 lg:sticky lg:top-4'}>
        <button
          className={BUTTON_SECONDARY}
          data-test={'source-test'}
          disabled={!clean || ask.isPending || Boolean(test?.waiting)}
          onClick={() => ask.execute(request)}
          type={'button'}
        >
          <RefreshCw {...ICON} className={'size-5'} />
          {t(test ? 'admin.testAgain' : 'admin.test')}
        </button>

        {outcome}

        <button
          className={BUTTON_PRIMARY}
          data-test={'source-add'}
          disabled={!ready || save.isPending}
          onClick={submit}
          type={'button'}
        >
          <Check {...ICON} className={'size-5'} />
          {t('admin.saveSource')}
        </button>
      </div>
    </div>
  );
}
