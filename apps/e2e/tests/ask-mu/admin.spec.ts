import { createClient } from '@supabase/supabase-js';

import { Browser, expect, test } from '@playwright/test';

import { AccountsPageObject } from './accounts.po';

// Local Supabase only: the well-known development secret key
const admin = createClient(
  'http://127.0.0.1:54321',
  'sb_secret_N7UND0UgjKTVK-Uodkm0Hg_xSvEMPvz',
);

const TAG = `e2e-${Date.now()}`;
const OFFICE = `${TAG} Office`;
const SOURCE = 'https://metrouni.edu.bd/sites/university/test-page';

const row = (key: string, office: string) => ({
  key: `${TAG}-${key}`,
  kind: 'service',
  title_en: `${TAG} ${key}`,
  title_bn: `${TAG} শিরোনাম ${key}`,
  body_en: `English answer for ${key}.`,
  body_bn: `বাংলা উত্তর ${key}।`,
  office,
  source_url: SOURCE,
});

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

async function content(key: string) {
  const { data } = await admin
    .from('content')
    .select('body_en, owner, last_reviewed_at, rejected_at, edited_at')
    .eq('key', `${TAG}-${key}`)
    .single();

  return data!;
}

test.describe.configure({ mode: 'serial' });

test.describe('Review queue and admin pages', () => {
  test.beforeAll(async () => {
    const { error } = await admin
      .from('content')
      .insert([
        row('mine', OFFICE),
        row('edit', OFFICE),
        row('other', `${TAG} Elsewhere`),
      ]);

    expect(error).toBeNull();
  });

  test.afterAll(async () => {
    await admin.from('content').delete().like('key', `${TAG}%`);
    await admin.from('notices').delete().like('title', `${TAG}%`);
    await admin.from('chat_unanswered').delete().like('message', `${TAG}%`);
  });

  test('office staff review their own office only', async ({ browser }) => {
    const staff = await signInAs(browser, {
      role: 'staff',
      status: 'approved',
      office: OFFICE,
    });
    // By key: in edit mode the title is in an input, so text cannot find the card
    const card = (key: string) =>
      staff.page.locator(
        `[data-test="review-content"][data-key="${TAG}-${key}"]`,
      );

    await staff.page.goto('/home');
    await staff.page.getByTestId('review-link').click();

    await test.step('the queue holds this office and no other', async () => {
      await expect(card('mine')).toBeVisible();
      await expect(card('edit')).toBeVisible();
      await expect(card('other')).toBeHidden();
    });

    await test.step('approving makes the reviewer the owner', async () => {
      await card('mine').getByTestId('review-approve').click();
      await expect(card('mine')).toBeHidden();
      await expect
        .poll(async () => (await content('mine')).owner)
        .toBe(staff.id);
    });

    await test.step('an edit is saved as a draft', async () => {
      await card('edit').getByTestId('review-edit').click();
      await card('edit')
        .getByTestId('review-body-en')
        .fill('Edited in the app.');
      await card('edit').getByTestId('review-save').click();
      await expect
        .poll(async () => (await content('edit')).body_en)
        .toBe('Edited in the app.');
      expect((await content('edit')).edited_at).not.toBeNull();
      expect((await content('edit')).last_reviewed_at).toBeNull();
    });

    await test.step('a rejected row moves to the rejected list', async () => {
      await card('edit').getByTestId('review-reject').click();
      await expect(card('edit')).toBeHidden();
      await staff.page.getByTestId('chip-review-state-rejected').click();
      await expect(card('edit')).toBeVisible();
      await expect(card('edit')).toHaveAttribute('data-state', 'rejected');
    });

    const boss = await signInAs(browser, { role: 'admin', status: 'approved' });

    await test.step('the audit log shows who approved', async () => {
      await boss.page.goto('/home/admin/audit');
      await expect(
        boss.page
          .getByTestId('audit-row')
          .filter({ hasText: 'content.review' })
          .filter({ hasText: `${TAG}-mine` })
          .filter({ hasText: staff.email }),
      ).toBeVisible();
    });

    await test.step('admin suspends the staff member', async () => {
      await boss.page.goto(`/home/admin/users?q=${staff.email}`);
      const user = boss.page.getByTestId('user-row');

      await expect(user).toHaveCount(1);
      await user.getByTestId('user-open').click();
      await user.getByTestId('user-status').selectOption('suspended');
      await user.getByTestId('user-save').click();
      await expect(user.getByText('Suspended', { exact: true })).toBeVisible();
    });

    await test.step('a suspended person loses the queue on the next request', async () => {
      await staff.page.goto('/home/review');
      await expect(staff.page.getByText('Page not found')).toBeVisible();
    });
  });

  test('a teacher verifies an Unverified notice of their department', async ({
    browser,
  }) => {
    const { error } = await admin.from('notices').insert({
      title: `${TAG} lab moved`,
      category: 'class_change',
      department: 'cse',
      trust: 'unverified',
    });

    expect(error).toBeNull();

    const teacher = await signInAs(browser, {
      role: 'teacher',
      status: 'approved',
      department: 'cse',
    });

    await teacher.page.goto('/home/review');

    const notice = teacher.page
      .getByTestId('review-notice')
      .filter({ hasText: `${TAG} lab moved` });

    await notice.getByTestId('notice-verify').click();
    await expect(notice).toBeHidden();

    await expect
      .poll(async () => {
        const { data } = await admin
          .from('notices')
          .select('trust')
          .eq('title', `${TAG} lab moved`)
          .single();

        return data?.trust;
      })
      .toBe('official');
  });

  test('admin sees sources and dismisses a question that is not a university one', async ({
    browser,
  }) => {
    const { data: question } = await admin
      .from('chat_unanswered')
      .insert({ message: `${TAG} hostel fee koto`, reason: 'no_match' })
      .select('id')
      .single();

    const boss = await signInAs(browser, { role: 'admin', status: 'approved' });

    await boss.page.goto('/home/admin/sources');
    await expect(
      boss.page
        .getByTestId('source-card')
        .filter({ hasText: 'MU Website Notices' }),
    ).toBeVisible();
    await expect(
      boss.page.getByTestId('source-row').filter({ hasText: 'WhatsApp' }),
    ).toBeVisible();

    await boss.page.goto('/home/admin/questions');

    const item = boss.page
      .getByTestId('todo-unanswered')
      .filter({ hasText: `${TAG} hostel fee koto` });

    await item.getByTestId('questions-teach').click();

    const sheet = boss.page.getByTestId('teach-sheet');

    await expect(sheet.getByTestId('teach-question')).toHaveText(
      `“${TAG} hostel fee koto”`,
    );
    await sheet.getByTestId('teach-dismiss').click();
    await expect(item).toHaveCount(0);

    await expect
      .poll(async () => {
        const { data } = await admin
          .from('chat_unanswered')
          .select('assigned_topic, status')
          .eq('id', question!.id)
          .single();

        return data;
      })
      .toEqual({ assigned_topic: 'out_of_scope', status: 'dismissed' });
  });

  test('admin adds a user and gives them a new password', async ({
    browser,
  }) => {
    const boss = await signInAs(browser, { role: 'admin', status: 'approved' });
    const email = `${TAG}-added@makerkit.dev`;
    const sheet = boss.page.getByTestId('user-add-sheet');

    // Signs in on a fresh page and tells whether it worked
    const signsIn = async (password: string) => {
      const page = await (await browser.newContext()).newPage();
      const account = new AccountsPageObject(page);

      await page.goto('/auth/sign-in');
      await account.auth.signIn({ email, password });
      await page.waitForURL(/\/home/, { timeout: 5000 }).catch(() => null);

      const signedIn = page.url().includes('/home');
      await page.context().close();

      return signedIn;
    };

    let first = '';

    await test.step('the account is made and its password shown once', async () => {
      await boss.page.goto('/home/admin/users');
      await boss.page.getByTestId('user-add').click();
      await sheet.getByTestId('user-add-email').fill(email);
      await sheet.getByTestId('user-add-submit').click();
      await expect(sheet.getByTestId('user-added')).toContainText(email);

      first = await sheet.getByTestId('one-time-password').inputValue();
      expect(first).toHaveLength(16);
      expect(await signsIn(first)).toBe(true);
    });

    await test.step('the same email twice is refused', async () => {
      await boss.page.reload();
      await boss.page.getByTestId('user-add').click();
      await sheet.getByTestId('user-add-email').fill(email.toUpperCase());
      await sheet.getByTestId('user-add-submit').click();
      await expect(sheet.getByTestId('user-add-error')).toContainText(
        'already exists',
      );
    });

    await test.step('a new password replaces the old one', async () => {
      await boss.page.goto(`/home/admin/users?q=${email}`);
      const user = boss.page.getByTestId('user-row');

      await user.getByTestId('user-open').click();
      await user.getByTestId('user-new-password').click();

      const second = await user.getByTestId('one-time-password').inputValue();

      expect(second).not.toBe(first);
      expect(await signsIn(first)).toBe(false);
      expect(await signsIn(second)).toBe(true);
    });

    await test.step('the audit log names both, never the password', async () => {
      await boss.page.goto('/home/admin/audit');
      const rows = boss.page.getByTestId('audit-row');

      await expect(
        rows.filter({ hasText: 'auth.create_user' }).filter({ hasText: email }),
      ).toBeVisible();
      await expect(
        rows.filter({ hasText: 'auth.set_password' }),
      ).not.toHaveCount(0);
      await expect(rows.filter({ hasText: first })).toHaveCount(0);
    });

    const { data } = await admin.auth.admin.listUsers({ perPage: 1000 });
    const added = data.users.find((user) => user.email === email);

    if (added) {
      await admin.auth.admin.deleteUser(added.id);
    }
  });

  test('admin turns automatic approval on and off', async ({ browser }) => {
    const boss = await signInAs(browser, { role: 'admin', status: 'approved' });
    const staff = await signInAs(browser, {
      role: 'staff',
      status: 'approved',
      office: OFFICE,
    });
    const box = boss.page.getByTestId('auto-approve');

    try {
      await boss.page.goto('/home');
      await boss.page.getByTestId('admin-app-settings-link').click();
      await expect(box).toHaveAttribute('data-state', 'off');

      await test.step('turning it on asks first', async () => {
        await boss.page.getByTestId('auto-approve-switch').click();
        const sheet = boss.page.getByTestId('auto-approve-confirm');

        await expect(sheet).toBeVisible();
        await sheet.getByTestId('auto-approve-turn-on').click();
        await expect(box).toHaveAttribute('data-state', 'on');
        await expect(box).toContainText(`${TAG} person`);
      });

      await test.step('a row the loader writes is approved, under the admin', async () => {
        const { error } = await admin
          .from('content')
          .insert(row('auto', OFFICE));

        expect(error).toBeNull();
        expect((await content('auto')).last_reviewed_at).not.toBeNull();
        expect((await content('auto')).owner).toBe(boss.id);
      });

      await test.step('office staff see the line, and approving makes it theirs', async () => {
        const card = staff.page.locator(
          `[data-test="review-content"][data-key="${TAG}-auto"]`,
        );

        await staff.page.goto('/home/review?state=auto');
        await expect(staff.page.getByTestId('review-auto-line')).toBeVisible();
        await expect(card).toHaveAttribute('data-state', 'auto');
        await card.getByTestId('review-approve').click();
        await expect(card).toBeHidden();
        await expect
          .poll(async () => (await content('auto')).owner)
          .toBe(staff.id);
      });

      await test.step('turning it off happens at once', async () => {
        await boss.page.getByTestId('auto-approve-switch').click();
        await expect(box).toHaveAttribute('data-state', 'off');

        const { error } = await admin
          .from('content')
          .insert(row('after', OFFICE));

        expect(error).toBeNull();
        expect((await content('after')).last_reviewed_at).toBeNull();
      });
    } finally {
      // The rule is app-wide: never leave it on for the tests after this one
      await boss.page.goto('/home/admin/app-settings');

      if ((await box.getAttribute('data-state')) === 'on') {
        await boss.page.getByTestId('auto-approve-switch').click();
        await expect(box).toHaveAttribute('data-state', 'off');
      }
    }
  });

  test('admin fetches a source now, sets how often and pauses it', async ({
    browser,
  }) => {
    const NAME = 'MU Website Notices';
    const setWebsite = async (values: Record<string, unknown>) => {
      const { error } = await admin
        .from('sources')
        .update(values)
        .eq('name', NAME);

      expect(error).toBeNull();
    };

    const minuteAgo = new Date(Date.now() - 60_000).toISOString();

    await setWebsite({
      every_minutes: 15,
      is_active: true,
      fetch_requested_at: null,
      run_started_at: minuteAgo,
      last_success_at: minuteAgo,
    });

    try {
      const boss = await signInAs(browser, {
        role: 'admin',
        status: 'approved',
      });

      await boss.page.goto('/home/admin/sources');

      const card = boss.page
        .getByTestId('source-card')
        .filter({ hasText: NAME });

      await expect(card).toHaveAttribute('data-state', 'idle');
      await card.getByTestId('fetch-now').click();
      await expect(card).toHaveAttribute('data-state', 'asked');
      await expect(card.getByTestId('fetch-now')).toBeDisabled();

      // The collector picks the request up: the page follows it on its own
      await setWebsite({ run_started_at: new Date().toISOString() });
      await expect(card).toHaveAttribute('data-state', 'running', {
        timeout: 15_000,
      });
      await setWebsite({
        last_success_at: new Date(Date.now() + 1000).toISOString(),
      });
      await expect(card).toHaveAttribute('data-state', 'idle', {
        timeout: 15_000,
      });
      await expect(
        boss.page.getByText(`${NAME}: the run has finished`),
      ).toBeVisible();
      // One request a minute: the button waits out the rest of it
      await expect(card.getByTestId('fetch-now')).toContainText('Ask again in');
      await expect(card.getByTestId('fetch-now')).toBeDisabled();

      await card.getByTestId('source-settings').click();

      const sheet = boss.page.getByTestId('source-settings-sheet');

      await sheet
        .locator('label')
        .filter({ hasText: /^5 min$/ })
        .click();
      await sheet.getByTestId('source-active').click();
      await sheet.getByTestId('source-save').click();

      await expect(card).toHaveAttribute('data-state', 'paused');
      await expect(card).toContainText('Paused by');
      await expect(card.getByTestId('fetch-now')).toBeDisabled();

      const { data } = await admin
        .from('sources')
        .select('every_minutes, is_active')
        .eq('name', NAME)
        .single();

      expect(data).toEqual({ every_minutes: 5, is_active: false });

      // Alerts are not set up locally, so the test alert cannot be sent
      const alerts = boss.page.getByTestId('alerts-card');

      await expect(alerts).toHaveAttribute('data-state', 'off');
      await expect(alerts.getByTestId('test-alert')).toBeDisabled();
    } finally {
      await setWebsite({
        every_minutes: 15,
        is_active: true,
        fetch_requested_at: null,
      });
    }
  });

  test('only an admin reaches the admin pages', async ({ browser }) => {
    const staff = await signInAs(browser, {
      role: 'staff',
      status: 'approved',
      office: OFFICE,
    });

    for (const path of [
      'users',
      'sources',
      'questions',
      'audit',
      'app-settings',
      'knowledge',
    ]) {
      await staff.page.goto(`/home/admin/${path}`);
      await expect(staff.page.getByText('Page not found')).toBeVisible();
    }
  });
});

test.describe('Privacy and headers', () => {
  test('a guest can read what is kept, from the sign-in page', async ({
    page,
  }) => {
    await page.goto('/auth/sign-in');
    await page.getByTestId('sign-in-privacy').click();
    await expect(page.getByTestId('privacy')).toBeVisible();
  });

  test('pages carry a nonce policy and the other security headers', async ({
    page,
  }) => {
    const response = await page.goto('/notices');
    const headers = response!.headers();

    expect(headers['content-security-policy']).toMatch(
      /script-src[^;]*'nonce-/,
    );
    expect(headers['x-frame-options']).toBe('SAMEORIGIN');
    expect(headers['x-content-type-options']).toBe('nosniff');
    expect(headers['referrer-policy']).toBeTruthy();
  });
});
