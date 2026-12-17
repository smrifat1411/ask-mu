import { createClient } from '@supabase/supabase-js';

import { Browser, expect, test } from '@playwright/test';

import { AccountsPageObject } from './accounts.po';

// Local Supabase only: the well-known development secret key
const admin = createClient(
  process.env.E2E_SUPABASE_URL ?? 'http://127.0.0.1:54321',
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

  test('admin adds a listing after a test, changes it, archives and restores it', async ({
    browser,
  }) => {
    const NAME = `${TAG} Listing`;
    const ADDRESS = `https://metrouni.edu.bd/sites/${TAG}/announcement`;

    try {
      const boss = await signInAs(browser, {
        role: 'admin',
        status: 'approved',
      });

      await boss.page.goto('/home/admin/sources');
      await boss.page.getByTestId('add-source').click();
      await boss.page.waitForURL('**/home/admin/sources/new');

      await boss.page.getByTestId('source-name').fill(NAME);
      await boss.page.getByTestId('source-address').fill(ADDRESS);
      await expect(boss.page.getByTestId('source-add')).toBeDisabled();
      await boss.page.getByTestId('source-test').click();
      await expect(boss.page.getByTestId('source-testing')).toBeVisible();

      // A stand-in for the collector: it read the page and found three notices
      const { error } = await admin
        .from('source_tests')
        .update({
          started_at: new Date().toISOString(),
          finished_at: new Date().toISOString(),
          state: 'ok',
          result: {
            found: 3,
            kinds: { notice_board: 2, exam_schedule: 0, class_routine: 1 },
            rows: [[`${TAG} first notice`, '2026-11-10', 'notice_board']],
            seconds: 1.2,
          },
        })
        .eq('address', ADDRESS);

      expect(error).toBeNull();

      const result = boss.page.getByTestId('source-test-result');

      await expect(result).toHaveAttribute('data-state', 'ok', {
        timeout: 10_000,
      });
      await expect(result).toContainText('Found 3 notices');
      await expect(boss.page.getByText(`${TAG} first notice`)).toBeVisible();

      // Another address is untested, so Save waits for a new test
      await boss.page.getByTestId('source-address').fill(`${ADDRESS}x`);
      await expect(boss.page.getByTestId('source-test-stale')).toBeVisible();
      await expect(boss.page.getByTestId('source-add')).toBeDisabled();
      await boss.page.getByTestId('source-address').fill(ADDRESS);
      await boss.page.getByTestId('source-add').click();

      await boss.page.waitForURL('**/home/admin/sources');

      const card = boss.page
        .getByTestId('source-card')
        .filter({ hasText: NAME });

      await expect(card).toBeVisible();
      await card.getByTestId('source-settings').click();

      const sheet = boss.page.getByTestId('source-settings-sheet');

      await sheet.locator('label').filter({ hasText: /^3 s$/ }).click();
      await sheet.locator('label').filter({ hasText: /^5$/ }).click();
      await sheet.getByTestId('source-save').click();
      await expect(sheet).toBeHidden();

      await expect
        .poll(async () => {
          const { data } = await admin
            .from('sources')
            .select('delay_seconds, pages_per_run')
            .eq('name', NAME)
            .single();

          return data;
        })
        .toEqual({ delay_seconds: 3, pages_per_run: 5 });

      await card.getByTestId('source-settings').click();
      await sheet.getByTestId('source-archive').click();
      await boss.page.getByTestId('source-archive-confirm').click();
      await expect(card).toBeHidden();

      const archived = boss.page.getByTestId('archived-sources');

      await archived.locator('summary').click();
      await archived
        .getByTestId('archived-row')
        .filter({ hasText: NAME })
        .getByTestId('source-restore')
        .click();

      // Back, paused, so it does not fetch until an admin says so
      await expect(card).toHaveAttribute('data-state', 'paused');
    } finally {
      await admin.from('sources').delete().eq('name', NAME);
    }
  });

  test('admin adds another site by selectors and a feed, both Unverified', async ({
    browser,
  }) => {
    const LISTING = `${TAG} Other listing`;
    const FEED = `${TAG} Other feed`;
    const ADDRESS = `https://news.example.org/${TAG}`;
    const FEED_ADDRESS = `https://news.example.org/${TAG}.xml`;

    // A stand-in for the collector: it answers the newest unanswered test of an address
    const answer = async (address: string, result: object) => {
      const { error } = await admin
        .from('source_tests')
        .update({
          started_at: new Date().toISOString(),
          finished_at: new Date().toISOString(),
          state: 'ok',
          result,
        })
        .eq('address', address)
        .is('state', null);

      expect(error).toBeNull();
    };

    try {
      const boss = await signInAs(browser, {
        role: 'admin',
        status: 'approved',
      });

      await boss.page.goto('/home/admin/sources/new');
      await boss.page.getByTestId('source-name').fill(LISTING);
      await boss.page.getByTestId('source-address').fill(ADDRESS);

      // Another site: its own selectors, and Official is not offered
      await expect(boss.page.getByTestId('source-selectors')).toBeVisible();
      await expect(
        boss.page.getByRole('radio', { name: 'Official' }),
      ).toBeDisabled();
      await expect(
        boss.page.getByText('Official is only for metrouni.edu.bd'),
      ).toBeVisible();

      // The database refuses a test without the link and title selectors, at once
      await boss.page.getByTestId('source-test').click();
      await expect(boss.page.getByTestId('source-test-result')).toContainText(
        'Write the link and title selectors first',
      );

      await boss.page.getByTestId('source-selector-link').fill('ul.e2e a');
      await boss.page.getByTestId('source-selector-title').fill('h1');
      await expect(boss.page.getByTestId('source-test-stale')).toBeVisible();
      await expect(boss.page.getByTestId('source-test')).toBeEnabled({
        timeout: 10_000,
      });
      // The database takes one test request from an admin every 5 seconds
      await boss.page.waitForTimeout(5_000);
      await boss.page.getByTestId('source-test').click();
      await expect(boss.page.getByTestId('source-testing')).toBeVisible();

      await answer(ADDRESS, {
        found: 2,
        rows: [
          [`${TAG} other first`, '2026-11-18', null],
          [`${TAG} other second`, null, null],
        ],
        excerpt: 'Starts on Sunday.',
        seconds: 4.1,
      });

      const result = boss.page.getByTestId('source-test-result');

      await expect(result).toHaveAttribute('data-state', 'ok', {
        timeout: 10_000,
      });
      await expect(result).toContainText('Found 2 notices on the first page.');
      await expect(boss.page.getByTestId('source-test-rows')).toContainText(
        'Starts on Sunday.',
      );

      // Other selectors are untested, so Save waits for a new test
      await boss.page.getByTestId('source-selector-title').fill('h2');
      await expect(boss.page.getByTestId('source-add')).toBeDisabled();
      await boss.page.getByTestId('source-selector-title').fill('h1');
      await boss.page.getByTestId('source-add').click();
      await boss.page.waitForURL('**/home/admin/sources');

      const card = boss.page
        .getByTestId('source-card')
        .filter({ hasText: LISTING });

      await expect(card).toContainText('news.example.org, read with selectors');

      const { data: listing } = await admin
        .from('sources')
        .select('url, config')
        .eq('name', LISTING)
        .single();

      expect(listing).toEqual({
        url: ADDRESS,
        config: {
          reader: 'selectors',
          selectors: { link: 'ul.e2e a', title: 'h1' },
          trust: 'unverified',
        },
      });

      // Settings show the selectors; kinds and pages per run belong to the university layout
      await card.getByTestId('source-settings').click();

      const sheet = boss.page.getByTestId('source-settings-sheet');

      await expect(sheet).toContainText('ul.e2e a');
      await expect(sheet).not.toContainText('Listing pages per run');
      await expect(sheet).not.toContainText('Collect these kinds');
      await expect(
        sheet.getByRole('radio', { name: 'Official' }),
      ).toBeDisabled();
      await boss.page.keyboard.press('Escape');

      // A feed: nothing to set up
      await boss.page.goto('/home/admin/sources/new');
      await boss.page.getByTestId('source-kind-feed').click();
      await boss.page.getByTestId('source-name').fill(FEED);
      await boss.page.getByTestId('source-address').fill(FEED_ADDRESS);
      await expect(boss.page.getByTestId('source-selectors')).toBeHidden();
      await expect(boss.page.getByTestId('source-test')).toBeEnabled({
        timeout: 10_000,
      });
      await boss.page.waitForTimeout(5_000);
      await boss.page.getByTestId('source-test').click();
      await expect(boss.page.getByTestId('source-testing')).toBeVisible();
      await answer(FEED_ADDRESS, {
        found: 4,
        rows: [[`${TAG} feed item`, '2026-11-19', null]],
        seconds: 2.3,
      });
      await expect(boss.page.getByTestId('source-test-result')).toContainText(
        'Found 4 items in the feed.',
        { timeout: 10_000 },
      );
      await boss.page.getByTestId('source-add').click();
      await boss.page.waitForURL('**/home/admin/sources');

      const { data: feed } = await admin
        .from('sources')
        .select('config')
        .eq('name', FEED)
        .single();

      expect(feed?.config).toEqual({ reader: 'feed', trust: 'unverified' });
    } finally {
      await admin.from('sources').delete().in('name', [LISTING, FEED]);
    }
  });

  test('admin adds a channel before the bot is set up, and sets the alert rules', async ({
    browser,
  }) => {
    const NAME = `${TAG} Channel`;
    const HANDLE = `@e2e_${Date.now()}`;

    try {
      const boss = await signInAs(browser, {
        role: 'admin',
        status: 'approved',
      });

      await boss.page.goto('/home/admin/sources/new');
      await boss.page.getByTestId('source-kind-telegram').click();
      await boss.page.getByTestId('source-name').fill(NAME);
      await boss.page.getByTestId('source-address').fill(HANDLE);
      await boss.page.getByTestId('source-test').click();

      // A stand-in for the monitor, which has no bot token here
      await expect
        .poll(async () => {
          const { data } = await admin
            .from('source_tests')
            .update({
              started_at: new Date().toISOString(),
              finished_at: new Date().toISOString(),
              state: 'unchecked',
            })
            .eq('address', HANDLE)
            .select('id');

          return data?.length;
        })
        .toBe(1);

      await expect(boss.page.getByTestId('source-test-result')).toHaveAttribute(
        'data-state',
        'unchecked',
        { timeout: 10_000 },
      );
      await boss.page.getByTestId('source-add').click();
      await boss.page.waitForURL('**/home/admin/sources');

      const card = boss.page
        .getByTestId('source-card')
        .filter({ hasText: NAME });

      await expect(card).toContainText('Waiting for the bot');
      await expect(card.getByTestId('fetch-now')).toHaveCount(0);

      await boss.page.getByTestId('monitor-rules').click();

      const rules = boss.page.getByTestId('monitor-rules-sheet');

      await rules
        .locator('label')
        .filter({ hasText: /^1 min$/ })
        .click();
      await rules.getByTestId('monitor-save').click();
      await expect(boss.page.getByTestId('alerts-card')).toContainText(
        'every minute',
      );

      // Back to the default: the rule is app-wide
      await boss.page.getByTestId('monitor-rules').click();
      await rules
        .locator('label')
        .filter({ hasText: /^5 min$/ })
        .click();
      await rules.getByTestId('monitor-save').click();
      await expect(boss.page.getByTestId('alerts-card')).toContainText(
        'every 5 minutes',
      );
    } finally {
      await admin.from('sources').delete().eq('name', NAME);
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
