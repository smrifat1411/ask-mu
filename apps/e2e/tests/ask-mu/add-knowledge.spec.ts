import { createClient } from '@supabase/supabase-js';

import { Browser, expect, test } from '@playwright/test';

import { AccountsPageObject } from './accounts.po';

import { readFileSync } from 'node:fs';
import { join } from 'node:path';

// Local Supabase only: the well-known development secret key
const admin = createClient(
  process.env.E2E_SUPABASE_URL ?? 'http://127.0.0.1:54321',
  'sb_secret_N7UND0UgjKTVK-Uodkm0Hg_xSvEMPvz',
);

const TAG = `e2e-${Date.now()}`;
const GUIDE = `${TAG} Hostel guide.pdf`;
const fixture = (name: string) =>
  readFileSync(join(__dirname, 'fixtures', name));

async function signInAsAdmin(browser: Browser) {
  const page = await (await browser.newContext()).newPage();
  const account = new AccountsPageObject(page);
  const email = account.auth.createRandomEmail();
  const { user } = await account.auth.bootstrapUser({
    email,
    name: `${TAG} admin`,
  });

  await AccountsPageObject.setProfile(user.id, {
    role: 'admin',
    status: 'approved',
  });
  await account.auth.loginAsUser({ email });

  return { page, id: user.id };
}

async function rowsOf(name: string) {
  const { data } = await admin
    .from('content')
    .select(
      'key, title_en, title_bn, body_en, last_reviewed_at, knowledge_sources!inner(name)',
    )
    .eq('knowledge_sources.name', name)
    .order('source_page');

  return data ?? [];
}

test.describe.configure({ mode: 'serial' });

test.describe('The admin adds knowledge', () => {
  test.afterAll(async () => {
    const { data } = await admin
      .from('knowledge_sources')
      .select('file_path')
      .like('name', `${TAG}%`);

    const files = (data ?? []).flatMap((s) =>
      s.file_path ? [s.file_path] : [],
    );

    if (files.length) {
      await admin.storage.from('knowledge_files').remove(files);
    }

    await admin.from('knowledge_sources').delete().like('name', `${TAG}%`);
  });

  test('a PDF becomes English-only drafts, a new version is matched, and it can go', async ({
    browser,
  }) => {
    const { page } = await signInAsAdmin(browser);
    const parts = page.getByTestId('knowledge-part');

    await page.goto('/home');
    await page.getByTestId('admin-knowledge-link').click();

    await test.step('reading the PDF finds its three parts', async () => {
      await page.getByTestId('knowledge-file').setInputFiles({
        name: GUIDE,
        mimeType: 'application/pdf',
        buffer: fixture('hostel-guide.pdf'),
      });

      await expect(parts).toHaveCount(3);
      await expect(parts.first()).toContainText('Applying for a hostel seat');
      await expect(parts.first()).toContainText('Page 1');
    });

    await test.step('one part is left out, the rest go to Review', async () => {
      await parts.nth(2).locator('input').uncheck();
      await page.getByTestId('knowledge-send').click();

      const source = page.locator(
        `[data-test="knowledge-source"][data-name="${GUIDE}"]`,
      );

      await expect(source).toContainText('2 parts');
      await expect(source).toContainText('English only');
      await expect(source).toContainText('2 waiting on Review');

      const rows = await rowsOf(GUIDE);

      expect(rows.map((row) => row.title_en)).toEqual([
        'Applying for a hostel seat',
        'Hostel visitors',
      ]);
      expect(rows.every((row) => row.title_bn === null)).toBe(true);
      expect(rows.every((row) => row.last_reviewed_at === null)).toBe(true);
    });

    await test.step('Review takes an English-only row as it is', async () => {
      const [first] = await rowsOf(GUIDE);
      const card = page.locator(
        `[data-test="review-content"][data-key="${first!.key}"]`,
      );

      await page.goto('/home/review');
      await expect(card).toContainText('English only');
      await expect(card).toContainText(`${GUIDE}, page 1`);
      await expect(card).toContainText('No Bangla yet');
      await card.getByTestId('review-approve').click();
      await expect(card).toBeHidden();
    });

    await test.step('chat answers from it and names the file and page', async () => {
      await page.goto('/chat');
      await page.getByRole('textbox').fill('How do I apply for a hostel seat?');
      await page.keyboard.press('Enter');

      const answer = page.getByTestId('chat-answer').first();

      await expect(answer).toContainText('Applying for a hostel seat');
      await expect(answer.getByTestId('chat-source')).toHaveText(
        `${GUIDE}, page 1`,
      );
    });

    await test.step('a new version: the same stays, a change waits, a gone part leaves', async () => {
      await page.goto('/home/admin/knowledge');
      await page
        .locator(`[data-test="knowledge-source"][data-name="${GUIDE}"]`)
        .click();
      await page.getByTestId('knowledge-new-version').click();
      await page.getByTestId('knowledge-file').setInputFiles({
        name: GUIDE,
        mimeType: 'application/pdf',
        buffer: fixture('hostel-guide-v2.pdf'),
      });

      await expect(page.getByTestId('knowledge-compare')).toBeVisible();
      await expect(parts.filter({ hasText: 'Applying' })).toHaveAttribute(
        'data-state',
        'same',
      );
      await expect(
        parts.filter({ hasText: 'Hostel visitors' }),
      ).toHaveAttribute('data-state', 'changed');
      await expect(
        parts.filter({ hasText: 'Hostel contacts' }),
      ).toHaveAttribute('data-state', 'new');
      await page.getByTestId('knowledge-send').click();

      await expect
        .poll(async () =>
          (await rowsOf(GUIDE)).map((row) => [
            row.title_en,
            Boolean(row.last_reviewed_at),
          ]),
        )
        .toEqual([
          ['Applying for a hostel seat', true],
          ['Hostel visitors', false],
          ['Hostel contacts', false],
        ]);
    });

    await test.step('removing it takes its answers out', async () => {
      await page
        .locator(`[data-test="knowledge-source"][data-name="${GUIDE}"]`)
        .click();
      await page.getByTestId('knowledge-remove').click();
      await page.getByTestId('knowledge-remove-confirm').click();

      await expect(
        page.locator(`[data-test="knowledge-source"][data-name="${GUIDE}"]`),
      ).toBeHidden();
      expect(await rowsOf(GUIDE)).toEqual([]);
    });
  });

  test('a scan and a link from another site are caught, and pasted Bangla is one part', async ({
    browser,
  }) => {
    const { page } = await signInAsAdmin(browser);
    const caught = page.getByTestId('knowledge-caught');
    const note = `${TAG} নোটিশ বোর্ড`;

    await page.goto('/home/admin/knowledge');

    await test.step('a scan', async () => {
      await page.getByTestId('knowledge-file').setInputFiles({
        name: `${TAG} scan.pdf`,
        mimeType: 'application/pdf',
        buffer: fixture('scan.pdf'),
      });
      await expect(caught).toHaveAttribute('data-caught', 'scan');
      await caught.getByRole('button', { name: 'Try another' }).click();
    });

    await test.step('another site', async () => {
      await page.getByTestId('knowledge-mode-link').click();
      await page.getByTestId('knowledge-link').fill('https://example.com/page');
      await page.getByTestId('knowledge-read').click();
      await expect(caught).toHaveAttribute('data-caught', 'link');
      await caught.getByRole('button', { name: 'Try another' }).click();
    });

    await test.step('pasted Bangla text', async () => {
      await page.getByTestId('knowledge-mode-text').click();
      await page.getByTestId('knowledge-text-title').fill('লাইব্রেরির নতুন সময়');
      await page
        .getByTestId('knowledge-text-body')
        .fill('পরীক্ষার সময় লাইব্রেরি সন্ধ্যা পর্যন্ত খোলা থাকবে।');
      await page.getByTestId('knowledge-text-note').fill(note);
      await page.getByTestId('knowledge-make-parts').click();

      await expect(page.getByTestId('knowledge-part')).toHaveCount(1);
      await page.getByTestId('knowledge-send').click();
      await expect(
        page.locator(`[data-test="knowledge-source"][data-name="${note}"]`),
      ).toContainText('Bangla only');

      const [row] = await rowsOf(note);

      expect(row?.title_en).toBeNull();
      expect(row?.title_bn).toBe('লাইব্রেরির নতুন সময়');
    });
  });
});
