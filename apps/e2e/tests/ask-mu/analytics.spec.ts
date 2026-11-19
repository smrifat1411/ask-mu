import { SupabaseClient, createClient } from '@supabase/supabase-js';

import { Browser, Page, expect, test } from '@playwright/test';

import { toCsv } from '../../../web/app/[locale]/(app)/home/admin/_lib/csv';
import { AccountsPageObject } from './accounts.po';

// Local Supabase only: the well-known development keys
const SUPABASE = process.env.E2E_SUPABASE_URL ?? 'http://127.0.0.1:54321';
const service = createClient(
  SUPABASE,
  'sb_secret_N7UND0UgjKTVK-Uodkm0Hg_xSvEMPvz',
);
const PUBLIC_KEY = 'sb_publishable_ACJWlzQHlZjBrEguHvfOxg_3BJgxAaH';

const TAG = `e2e-${Date.now()}`;
const ANALYTICS = '/home/admin/analytics';
const AUDIT = '/home/admin/audit';

async function signInAs(
  browser: Browser,
  values: Parameters<typeof AccountsPageObject.setProfile>[1],
) {
  const page = await (await browser.newContext()).newPage();
  const account = new AccountsPageObject(page);
  const email = account.auth.createRandomEmail();
  const { user } = await account.auth.bootstrapUser({
    email,
    name: `${TAG} person`,
  });

  await AccountsPageObject.setProfile(user.id, values);
  await account.auth.loginAsUser({ email });

  return { page, email, id: user.id };
}

// The person's own session, so the database decides what they may read, as for the page
async function sessionOf(email: string) {
  const client = createClient(SUPABASE, PUBLIC_KEY, {
    auth: { persistSession: false },
  });
  const { error } = await client.auth.signInWithPassword({
    email,
    password: 'testingpassword',
  });

  if (error) {
    throw error;
  }

  return client;
}

async function today(client: SupabaseClient) {
  const { data, error } = await client.rpc('ask_mu_analytics', { p_days: 7 });

  if (error) {
    throw error;
  }

  return data.days.at(-1) as {
    answered: number;
    missed: number;
    other: number;
  };
}

async function ask(page: Page, text: string) {
  const replies = page.getByTestId('chat-reply');
  const before = await replies.count();

  await expect(async () => {
    await page.getByTestId('chat-input').fill(text);
    await expect(page.getByTestId('chat-send')).toBeEnabled({ timeout: 500 });
  }).toPass();
  await page.getByTestId('chat-input').press('Enter');
  await expect(replies).toHaveCount(before + 1);
}

// No browser: what goes into a spreadsheet
test('CSV cells are quoted where needed and never run as a formula', () => {
  expect(
    toCsv([
      ['a', 1, null],
      ['=SUM(A1)', '-2', 'say "hi", ok'],
      ['লাইব্রেরি', '@x', 'two\nlines'],
    ]),
  ).toBe(
    '﻿a,1,\r\n' +
      `"'=SUM(A1)","'-2","say ""hi"", ok"\r\n` +
      'লাইব্রেরি,"\'@x","two\nlines"\r\n',
  );
});

test.describe.configure({ mode: 'serial' });

test.describe('Analytics', () => {
  test('each chat reply is counted once, by how it ended', async ({
    browser,
  }) => {
    const boss = await signInAs(browser, { role: 'admin', status: 'approved' });
    const client = await sessionOf(boss.email);
    const before = await today(client);

    const guest = await (await browser.newContext()).newPage();

    await guest.goto('/chat');
    await ask(guest, 'hello');
    await ask(guest, 'class room koi');

    // Written after the reply, so it lands a moment later
    await expect(async () => {
      const now = await today(client);

      expect(now.other - before.other).toBe(1);
      expect(now.missed - before.missed).toBe(1);
      expect(now.answered).toBe(before.answered);
    }).toPass({ timeout: 10_000 });
  });

  test('the admin reads the numbers, the trend, the misses and the CSV', async ({
    browser,
  }) => {
    const { page } = await signInAs(browser, {
      role: 'admin',
      status: 'approved',
    });

    await page.goto('/home');
    await page.getByTestId('admin-analytics-link').click();
    await expect(page).toHaveURL(new RegExp(`${ANALYTICS}$`));
    await expect(page.getByTestId('tab-analytics-30')).toHaveAttribute(
      'aria-current',
      'page',
    );

    await page.getByTestId('tab-analytics-7').click();
    await expect(page.getByTestId('analytics-questions')).toBeVisible();
    await expect(page.getByTestId('analytics-misses')).toContainText(
      'Class room',
    );

    // A bar reads out its day when pointed at; the latest is read first
    const bars = page.getByTestId('analytics-bar');

    await expect(bars).toHaveCount(7);
    await expect(page.getByTestId('analytics-readout')).toHaveText(
      (await bars.last().getAttribute('aria-label'))!,
    );
    await bars.first().hover();
    await expect(page.getByTestId('analytics-readout')).toHaveText(
      (await bars.first().getAttribute('aria-label'))!,
    );

    await page.getByTestId('analytics-who-department').click();
    await expect(page).toHaveURL(/days=7&who=department/);

    // 90 days come as weeks
    await page.getByTestId('tab-analytics-90').click();
    await expect(bars).toHaveCount(13);
    await expect(page.getByTestId('analytics-trend')).toContainText(
      'Questions per week',
    );

    const download = page.waitForEvent('download');

    await page.getByTestId('analytics-csv-misses').click();
    expect((await download).suggestedFilename()).toBe(
      'ask-mu-misses-90-days.csv',
    );

    const csv = await page.request.get(`${ANALYTICS}/csv?table=trend&days=7`);
    const text = await csv.text();

    expect(csv.headers()['content-type']).toContain('text/csv');
    expect(text.charCodeAt(0)).toBe(0xfeff);
    expect(text.slice(1).trim().split('\r\n')).toEqual([
      'date,answered,not_answered,greetings_and_out_of_scope',
      ...Array(7).fill(
        expect.stringMatching(/^\d{4}-\d{2}-\d{2},\d+,\d+,\d+$/),
      ),
    ]);
  });

  test('only an admin opens Analytics or its CSV; Privacy says what is counted', async ({
    browser,
    page,
  }) => {
    await page.goto('/privacy');
    await expect(
      page.getByRole('heading', { name: 'Counting use' }),
    ).toBeVisible();

    await page.goto(ANALYTICS);
    await expect(page).toHaveURL(/sign-in/);

    const guestCsv = await page.request.get(`${ANALYTICS}/csv?table=trend`);

    expect(guestCsv.headers()['content-type'] ?? '').not.toContain('text/csv');

    const student = await signInAs(browser, {
      status: 'approved',
      department: 'cse',
      batch: '58',
    });

    expect((await student.page.goto(ANALYTICS))?.status()).toBe(404);
    expect(
      (await student.page.request.get(`${ANALYTICS}/csv?table=trend`)).status(),
    ).toBe(404);
    expect((await student.page.request.get(`${AUDIT}/csv`)).status()).toBe(404);
  });

  test('the audit log filters by who and area, and exports what matches', async ({
    browser,
  }) => {
    const boss = await signInAs(browser, { role: 'admin', status: 'approved' });
    const client = await sessionOf(boss.email);

    // One audited action by this admin: closing a report
    const { data: report } = await service
      .from('chat_reports')
      .insert({
        message: `${TAG} q`,
        answer: `${TAG} a`,
        content_key: 'x',
        reason: 'wrong',
      })
      .select('id')
      .single();
    const { error } = await client.rpc('ask_mu_set_report_status', {
      p_id: report!.id,
      p_status: 'fixed',
    });

    expect(error).toBeNull();

    const { page } = boss;

    await page.goto(AUDIT);
    await page.getByTestId('audit-filters').click();
    await page.locator('#audit-who').selectOption(boss.id);
    await page.locator('#audit-area').selectOption('questions');
    await page.getByTestId('audit-apply').click();

    await expect(page).toHaveURL(new RegExp(`who=${boss.id}`));
    await expect(page.getByTestId('audit-row')).toHaveCount(1);
    await expect(page.getByTestId('audit-count')).toHaveText('1 entry matches');

    const csv = await page.request.get(
      `${AUDIT}/csv?who=${boss.id}&area=questions`,
    );
    const lines = (await csv.text()).slice(1).trim().split('\r\n');

    expect(lines).toHaveLength(2);
    expect(lines[1]).toContain('report.status');
    expect(lines[1]).toContain(boss.email);

    // The same person in another area: nothing
    await page.locator('#audit-area').selectOption('notices');
    await page.getByTestId('audit-apply').click();
    await expect(page.getByTestId('audit-empty')).toBeVisible();
  });
});
