import { createClient } from '@supabase/supabase-js';

import { Page, expect, test } from '@playwright/test';

import { AccountsPageObject } from './accounts.po';

// Local Supabase only: the well-known development secret key
const admin = createClient(
  process.env.E2E_SUPABASE_URL ?? 'http://127.0.0.1:54321',
  'sb_secret_N7UND0UgjKTVK-Uodkm0Hg_xSvEMPvz',
);

const TAG = `E2E${Date.now()}`;

const total = async (page: Page) => {
  const text = await page.getByTestId('notice-count').innerText();

  return Number(text.match(/\d+/)?.[0]);
};

async function signInAs(
  page: Page,
  values: Parameters<typeof AccountsPageObject.setProfile>[1],
) {
  const account = new AccountsPageObject(page);
  const email = account.auth.createRandomEmail();
  const { user } = await account.auth.bootstrapUser({ email, name: 'Tester' });

  await AccountsPageObject.setProfile(user.id, values);
  await account.auth.loginAsUser({ email });
}

test.describe('Notice Hub', () => {
  test.afterAll(async () => {
    await admin.from('notices').delete().like('title', `${TAG}%`);
  });

  test('a source that falls behind is shown, and the feed keeps working', async ({
    page,
  }) => {
    const name = `${TAG} Source`;
    const threeHoursAgo = new Date(Date.now() - 3 * 3600 * 1000).toISOString();

    const { data: source } = await admin
      .from('sources')
      .insert({ kind: 'other', name, last_success_at: threeHoursAgo })
      .select('id')
      .single();

    try {
      await page.goto('/notices');

      await expect(
        page.getByTestId('source-behind').filter({ hasText: name }),
      ).toContainText('Last updated');
      await expect(page.getByTestId('notice-row')).toHaveCount(20);

      await admin
        .from('sources')
        .update({ last_success_at: new Date().toISOString() })
        .eq('id', source!.id);

      await page.reload();

      await expect(
        page.getByTestId('source-behind').filter({ hasText: name }),
      ).toHaveCount(0);
    } finally {
      await admin.from('sources').delete().eq('id', source!.id);
    }
  });

  test('a guest browses, searches and filters without signing in', async ({
    page,
  }) => {
    await page.goto('/notices');

    const all = await total(page);

    expect(all).toBeGreaterThan(100);
    await expect(page.getByTestId('notice-row')).toHaveCount(20);

    await test.step('words match in any order', async () => {
      await page.getByTestId('notice-search').fill('routine exam');
      await page.getByTestId('notice-search').press('Enter');
      await page.waitForURL(/q=routine/);

      // The address changes before the new results arrive, so wait for them
      await expect.poll(() => total(page)).toBeLessThan(all);
      expect(await total(page)).toBeGreaterThan(0);
    });

    await test.step('a category keeps the search', async () => {
      await page.getByTestId('chip-category-exam').click();
      await page.waitForURL(/category=exam/);
      await expect(page).toHaveURL(/q=routine/);
    });

    await test.step('a search with no match says so', async () => {
      await page.goto('/notices?q=zzzznothing');
      await expect(page.getByTestId('notice-empty')).toBeVisible();
    });

    await test.step('pages move through the feed', async () => {
      await page.goto('/notices');

      const first = await page.getByTestId('notice-row').first().innerText();

      await page.getByTestId('notice-page-older').click();
      await page.waitForURL(/page=2/);
      await expect(page.getByTestId('notice-row').first()).not.toHaveText(
        first,
      );
    });

    await test.step('dates filter on the university clock', async () => {
      await page.goto('/notices?from=2026-10-01&to=2026-10-31');

      expect(await total(page)).toBeGreaterThan(0);
      await expect(page.getByTestId('notice-month')).toHaveText([
        'October 2026',
      ]);
    });
  });

  test('both Bangla encodings of a word find the same notices', async ({
    page,
  }) => {
    const search = async (word: string) => {
      await page.goto(`/notices?q=${encodeURIComponent(word)}`);

      return total(page);
    };

    const singleLetter = await search('বিশ্ববিদ্যালয়');
    const twoParts = await search('বিশ্ববিদ্যালয়');

    expect(singleLetter).toBeGreaterThan(0);
    expect(twoParts).toBe(singleLetter);
  });

  test('a broken link never breaks the page', async ({ page }) => {
    await page.goto('/notices');

    const all = await total(page);

    await page.goto(
      '/notices?category=nope&department=x&batch=abc&from=bad&to=bad&page=abc',
    );
    expect(await total(page)).toBe(all);

    await page.goto('/notices?q=*');
    expect(await total(page)).toBe(all);

    await page.goto(`/notices?q=${encodeURIComponent('100% _ \\')}`);
    await expect(page.getByTestId('notice-empty')).toBeVisible();

    await page.goto('/notices?page=9999');
    await expect(page.getByTestId('notice-empty')).toBeVisible();

    await page.goto('/notices/not-a-real-id');
    await expect(page.getByText('Page not found')).toBeVisible();

    // A real 404, not a 200 with the not-found screen: the list's loading.tsx sits in a
    // route group, so no fallback streams before the notice is checked (Batch 22)
    const missing = await page.goto(
      '/notices/7d1c4f4e-9d0e-4b27-8a55-000000000000',
    );
    expect(missing?.status()).toBe(404);
    await expect(page.getByText('Page not found')).toBeVisible();
  });

  test('a notice shows its label, source and original', async ({ page }) => {
    await page.goto('/notices');
    await page.getByTestId('notice-row').first().click();
    await page.waitForURL(/\/notices\/[0-9a-f-]{36}/);

    const notice = page.locator('article');

    await expect(notice.getByTestId('notice-title')).toBeVisible();
    await expect(notice.getByTestId('notice-trust-official')).toBeVisible();
    await expect(notice.getByTestId('notice-sources')).toContainText(
      'MU Website Notices',
    );
    await expect(notice.getByTestId('notice-original')).toHaveAttribute(
      'href',
      /^https:\/\/metrouni\.edu\.bd/,
    );
    await expect(page.locator('body')).not.toContainText('&nbsp;');
  });

  test('a Class Rep forwards a notice with its file', async ({
    browser,
    page,
    request,
  }) => {
    const title = `${TAG} forwarded exam change`;

    await signInAs(page, {
      role: 'class_rep',
      status: 'approved',
      department: 'cse',
      batch: '58',
    });

    // Role tools open from Account
    await page.goto('/home');
    await page.getByTestId('add-notice-link').click();
    await page.waitForURL('**/home/notices/new');

    await test.step('a Class Rep cannot post as official', async () => {
      await expect(
        page.getByTestId('notice-form-channel').locator('option'),
      ).not.toContainText(['Posted here directly']);
    });

    await test.step('the wrong file type is refused', async () => {
      await page.getByTestId('notice-form-file').setInputFiles({
        name: 'page.html',
        mimeType: 'text/html',
        buffer: Buffer.from('<script>alert(1)</script>'),
      });

      await expect(page.getByTestId('notice-form-file-error')).toContainText(
        'Choose a PDF',
      );
    });

    await test.step('a bad link is refused on the form', async () => {
      await page.getByTestId('notice-form-title').fill(title);
      await page.getByTestId('notice-form-link').fill('javascript:alert(1)');
      await page.getByTestId('notice-form-submit').click();

      await expect(page.getByText('Enter a full link')).toBeVisible();
      await page.getByTestId('notice-form-link').fill('');
    });

    await page
      .getByTestId('notice-form-body')
      .fill('The exam moved to Sunday.');
    await page.getByTestId('notice-form-category').selectOption('exam');
    await page.getByTestId('notice-form-department').selectOption('cse');
    await page.getByTestId('notice-form-batch').fill('58');
    await page.getByTestId('notice-form-file').setInputFiles({
      name: 'notice.pdf',
      mimeType: 'application/pdf',
      buffer: Buffer.from('%PDF-1.4 test'),
    });
    await page.getByTestId('notice-form-submit').click();
    await page.waitForURL(/\/notices\/[0-9a-f-]{36}/);

    // On a laptop the list sits beside the notice and carries the same badge
    const notice = page.locator('article');

    await test.step('it is labelled and warned as Unverified', async () => {
      await expect(notice.getByTestId('notice-trust-unverified')).toBeVisible();
      await expect(
        notice.getByTestId('notice-unverified-warning'),
      ).toBeVisible();
      await expect(notice.getByTestId('notice-sources')).toContainText(
        'WhatsApp',
      );
      await expect(notice.getByTestId('notice-added-by')).toContainText(
        'Class Rep',
      );
    });

    await test.step('the original file really opens', async () => {
      const href = await page.getByTestId('notice-file').getAttribute('href');
      const file = await request.get(href!);

      expect(file.status()).toBe(200);
      expect(await file.text()).toContain('%PDF');
    });

    await test.step('guests see it, for its audience', async () => {
      const guest = await (await browser.newContext()).newPage();

      await guest.goto(`/notices?q=${TAG}&department=cse&batch=58`);
      await expect(guest.getByTestId('notice-row')).toHaveCount(1);

      await guest.goto(`/notices?q=${TAG}&department=eee`);
      await expect(guest.getByTestId('notice-empty')).toBeVisible();
    });
  });

  test('a teacher posts Official, to their own department only', async ({
    page,
  }) => {
    await signInAs(page, {
      role: 'teacher',
      status: 'approved',
      department: 'cse',
    });

    await page.goto('/home/notices/new');
    await expect(page.getByTestId('notice-form-department')).toBeDisabled();
    await expect(page.getByTestId('notice-form-department')).toHaveValue('cse');

    await page.getByTestId('notice-form-title').fill(`${TAG} class moved`);
    await page.getByTestId('notice-form-submit').click();
    await page.waitForURL(/\/notices\/[0-9a-f-]{36}/);

    const notice = page.locator('article');

    await expect(notice.getByTestId('notice-trust-official')).toBeVisible();
    await expect(notice.getByTestId('notice-unverified-warning')).toBeHidden();
    await expect(notice.getByTestId('notice-audience')).toContainText(
      'Computer Science',
    );
  });

  test('a student cannot add a notice', async ({ page }) => {
    await signInAs(page, { status: 'approved' });

    await page.goto('/home');
    await expect(page.getByTestId('nav-account')).toHaveAttribute(
      'aria-current',
      'page',
    );
    await expect(page.getByTestId('add-notice-link')).toBeHidden();

    await page.goto('/home/notices/new');
    await expect(page.getByText('Page not found')).toBeVisible();
  });

  test('the filter sheet narrows the list, and its filters can be cleared', async ({
    page,
  }) => {
    await page.goto('/notices?q=exam');

    const all = await total(page);

    await page.getByTestId('notice-filters-open').click();

    const sheet = page.getByRole('dialog', { name: 'Filters' });

    await expect(sheet).toBeVisible();
    await sheet.getByTestId('notice-from').fill('2026-10-01');
    await sheet.getByTestId('notice-to').fill('2026-10-31');
    await sheet.getByTestId('notice-apply').click();
    await page.waitForURL(/from=2026-10-01/);

    // The search stays, the sheet closes, and the button says filters are on
    await expect(page).toHaveURL(/q=exam/);
    await expect(sheet).toBeHidden();
    await expect.poll(() => total(page)).toBeLessThan(all);
    await expect(page.getByTestId('notice-filters-open')).toHaveAccessibleName(
      'Filters, some on',
    );

    await page.getByTestId('notice-filters-open').click();
    await sheet.getByTestId('notice-clear').click();
    await page.waitForURL((url) => !url.search.includes('from='));
    await expect(page).toHaveURL(/q=exam/);
    await expect.poll(() => total(page)).toBe(all);

    await test.step('Escape closes the sheet', async () => {
      await page.getByTestId('notice-filters-open').click();
      await expect(sheet).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(sheet).toBeHidden();
    });
  });

  test('a laptop shows the list and a notice side by side', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/notices?category=exam');

    const notice = page.locator('article');
    const rows = page.getByTestId('notice-row');

    // The first notice opens beside the list
    await expect(notice.getByTestId('notice-title')).toHaveText(
      (await rows.first().locator('h3').innerText()).trim(),
    );

    const second = (await rows.nth(1).locator('h3').innerText()).trim();

    await rows.nth(1).click();
    await page.waitForURL(/\/notices\/[0-9a-f-]{36}\?category=exam/);

    await expect(notice.getByTestId('notice-title')).toHaveText(second);
    await expect(rows.nth(1)).toHaveAttribute('aria-current', 'page');
    await expect(page.getByTestId('chip-category-exam')).toHaveAttribute(
      'aria-current',
      'page',
    );

    await test.step('a phone shows the notice alone, with a way back', async () => {
      await page.setViewportSize({ width: 360, height: 740 });

      await expect(rows.first()).toBeHidden();
      await expect(notice.getByTestId('notice-title')).toHaveText(second);

      await page.getByRole('link', { name: 'Back' }).click();
      await page.waitForURL(/\/notices\?category=exam$/);
      await expect(rows.first()).toBeVisible();
    });
  });

  test('the Notices tab shows a dot until the Notice Hub is opened', async ({
    page,
  }) => {
    const dot = page.getByTestId('nav-new-notices');

    await page.goto('/chat');
    await expect(dot).toBeVisible();
    await expect(page.getByTestId('nav-notices')).toContainText('new notices');

    await page.getByTestId('nav-notices').click();
    await page.waitForURL('**/notices');
    await expect(dot).toBeHidden();

    await page.goto('/chat');
    await expect(page.getByTestId('nav-chat')).toBeVisible();
    await expect(dot).toBeHidden();
  });

  test('the Notice Hub reads in Bangla', async ({ page }) => {
    await page.goto('/bn/notices?from=2026-10-01&to=2026-10-31');

    await expect(page.locator('main h1')).toHaveText('নোটিশ');
    await expect(page.getByTestId('notice-count')).toContainText('টি নোটিশ');
    await expect(page.getByTestId('notice-month')).toHaveText(['অক্টোবর ২০২৬']);
    await expect(page.getByTestId('chip-category-exam')).toHaveText('পরীক্ষা');
    await expect(page.locator('body')).not.toContainText('askMu.');

    // The search keeps the language
    await page.getByTestId('notice-search').fill('exam');
    await page.getByTestId('notice-search').press('Enter');
    await page.waitForURL(/\/bn\/notices\?.*q=exam/);
  });

  test('a guest is sent to sign in before adding a notice', async ({
    page,
  }) => {
    await page.goto('/home/notices/new');
    await page.waitForURL(/\/auth\/sign-in/);
  });
});
