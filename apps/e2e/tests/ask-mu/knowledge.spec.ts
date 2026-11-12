import { createClient } from '@supabase/supabase-js';

import { Page, expect, test } from '@playwright/test';

import { AccountsPageObject } from './accounts.po';

// Local Supabase only: the well-known development secret key
const admin = createClient(
  'http://127.0.0.1:54321',
  'sb_secret_N7UND0UgjKTVK-Uodkm0Hg_xSvEMPvz',
);

const TAG = `e2e-${Date.now()}`;
const SOURCE = 'https://metrouni.edu.bd/sites/admission/test-page';
const REVIEWED = '2026-03-15T06:00:00+06:00';

const row = (key: string, values: Record<string, unknown>) => ({
  key: `${TAG}-${key}`,
  title_en: `${TAG} ${key}`,
  title_bn: `${TAG} শিরোনাম ${key}`,
  body_en: `English answer for ${key}.`,
  body_bn: `বাংলা উত্তর ${key}।`,
  source_url: SOURCE,
  ...values,
});

const rowOf = (page: Page, key: string) =>
  page.getByTestId('content-row').filter({ hasText: `${TAG} ${key}` });

async function open(page: Page, key: string) {
  const details = rowOf(page, key);

  await details.locator('summary').click();

  return details;
}

// One at a time: the first test needs a moment with no approved row, and the rest add some
test.describe.configure({ mode: 'serial' });

test.describe('Knowledge screens', () => {
  test('a section with no approved row says so plainly', async ({ page }) => {
    const { count } = await admin
      .from('content')
      .select('key', { count: 'exact', head: true })
      .not('last_reviewed_at', 'is', null);

    test.skip(Boolean(count), 'Rows are approved on this database');

    for (const path of ['/admission', '/services', '/directory']) {
      await page.goto(path);

      await expect(page.getByTestId('content-empty')).toBeVisible();
      await expect(page.getByTestId('content-lang-bn')).toBeHidden();
    }
  });

  test.describe('with reviewed rows', () => {
    test.beforeAll(async () => {
      const { data: users } = await admin.auth.admin.listUsers();
      const approval = {
        owner: users.users[0]!.id,
        last_reviewed_at: REVIEWED,
      };

      const rows = [
        row('fee', {
          ...approval,
          kind: 'admission',
          topic: 'fees',
          office: 'Admission Office',
          contact: 'info@metrouni.edu.bd, Ext. 112',
          body_en: `Form: ${SOURCE}/form.`,
        }),
        row('flagged', {
          ...approval,
          kind: 'admission',
          topic: 'fees',
          needs_review: true,
        }),
        row('draft', { kind: 'admission', topic: 'fees' }),
        row('service', { ...approval, kind: 'service', topic: 'library' }),
        row('no-topic', { ...approval, kind: 'service', topic: null }),
        row('service-draft', { kind: 'service', topic: 'library' }),
        row('person', {
          ...approval,
          kind: 'directory',
          topic: 'find_teacher',
          title_en: 'Zubayerul Karimuddin',
          title_bn: 'জুবায়েরুল করিমউদ্দিন',
          body_en: `Zubayerul Karimuddin, ${TAG} Office\nDesignation: Lecturer\nEmail: zubayerul@metrouni.edu.bd`,
          body_bn: `জুবায়েরুল করিমউদ্দিন, ${TAG} অফিস\nপদবি: প্রভাষক\nইমেইল: zubayerul@metrouni.edu.bd`,
          office: `${TAG} Office`,
        }),
        row('hidden-person', {
          kind: 'directory',
          topic: 'find_teacher',
          title_en: 'Zubayerul Draftsman',
          title_bn: 'জুবায়েরুল খসড়াউদ্দিন',
          office: `${TAG} Office`,
        }),
        ...Array.from({ length: 35 }, (_, index) =>
          row(`staff-${index}`, {
            ...approval,
            kind: 'directory',
            topic: 'find_office',
            office: `${TAG} Long Office`,
          }),
        ),
      ];

      // The rows differ in their columns, and a column one row leaves out must keep its default
      const { error } = await admin
        .from('content')
        .insert(rows, { defaultToNull: false });

      if (error) {
        throw new Error(error.message);
      }
    });

    test.afterAll(async () => {
      await admin.from('content').delete().like('key', `${TAG}%`);
    });

    test('a guest reads all three without signing in', async ({ page }) => {
      for (const path of ['/admission', '/services', '/directory']) {
        await page.goto(path);

        await expect(page).toHaveURL(new RegExp(`${path}$`));
        await expect(page.locator('main h1')).toBeVisible();
        // A guest signs in from the Account tab
        await expect(page.getByTestId('nav-account')).toBeVisible();
        await expect(page.locator('body')).not.toContainText('askMu.');
      }
    });

    test('the nav reaches each section, and marks the one open', async ({
      page,
    }) => {
      await page.goto('/notices');

      const top = page.getByRole('navigation', { name: 'Main' }).first();

      await top.getByRole('link', { name: 'Directory' }).click();
      await page.waitForURL('**/directory');
      await expect(
        top.getByRole('link', { name: 'Directory' }),
      ).toHaveAttribute('aria-current', 'page');
    });

    test('an approved row shows its text, office, contact, source and date', async ({
      page,
    }) => {
      await page.goto('/admission');

      const fee = await open(page, 'fee');

      await expect(
        page
          .locator('section')
          .filter({ has: page.getByRole('heading', { name: 'Fees' }) }),
      ).toContainText(`${TAG} fee`);
      await expect(fee).toContainText('Form:');
      await expect(
        fee.getByRole('link', { name: `${SOURCE}/form` }),
      ).toHaveAttribute('href', `${SOURCE}/form`);
      await expect(fee.getByTestId('content-office')).toHaveText(
        'Admission Office',
      );
      await expect(fee.getByTestId('content-contact')).toContainText(
        'Ext. 112',
      );
      await expect(
        fee.getByRole('link', { name: 'info@metrouni.edu.bd' }),
      ).toHaveAttribute('href', 'mailto:info@metrouni.edu.bd');
      await expect(fee.getByTestId('content-source')).toHaveAttribute(
        'href',
        SOURCE,
      );
      await expect(fee.getByTestId('content-reviewed')).toHaveText(
        'Last reviewed Mar 15, 2026',
      );
      await expect(fee.getByTestId('content-warning')).toHaveCount(0);
    });

    test('a row of the other kind stays on its own screen', async ({
      page,
    }) => {
      await page.goto('/services');

      await expect(rowOf(page, 'service')).toBeVisible();
      await expect(rowOf(page, 'fee')).toHaveCount(0);

      await test.step('a row with no topic is not lost', async () => {
        await expect(
          page
            .locator('section')
            .filter({ has: page.getByRole('heading', { name: 'More' }) }),
        ).toContainText(`${TAG} no-topic`);
      });
    });

    test('a flagged row shows the warning with the source link, already open', async ({
      page,
    }) => {
      await page.goto('/admission');

      const warning = rowOf(page, 'flagged').getByTestId('content-warning');

      await expect(warning).toBeVisible();
      await expect(warning).toContainText('source page changed');
      await expect(warning.getByRole('link')).toHaveAttribute('href', SOURCE);
    });

    test('a draft never appears, not even to staff', async ({ page }) => {
      const check = async () => {
        await page.goto('/admission');
        await expect(rowOf(page, 'fee')).toBeVisible();
        await expect(rowOf(page, 'draft')).toHaveCount(0);

        await page.goto('/services');
        await expect(rowOf(page, 'service')).toBeVisible();
        await expect(rowOf(page, 'service-draft')).toHaveCount(0);

        await page.goto('/directory?q=Draftsman');
        await expect(page.getByTestId('directory-no-match')).toBeVisible();

        await page.goto('/directory?q=Zubayerul');
        await expect(page.getByTestId('directory-row')).toHaveCount(1);
      };

      await check();

      // RLS lets a teacher read drafts, so only the screen keeps them out
      const account = new AccountsPageObject(page);
      const email = account.auth.createRandomEmail();
      const { user } = await account.auth.bootstrapUser({
        email,
        name: 'Tester',
      });

      await AccountsPageObject.setProfile(user.id, {
        role: 'teacher',
        status: 'approved',
        department: 'cse',
      });
      await account.auth.loginAsUser({ email });

      await check();
    });

    test('?lang=bn shows the content in Bangla, and the switch keeps the place', async ({
      page,
    }) => {
      await page.goto('/admission');
      await page.getByTestId('content-lang-bn').click();
      await page.waitForURL(/lang=bn/);

      const bangla = page
        .getByTestId('content-row')
        .filter({ hasText: 'শিরোনাম fee' });

      await bangla.locator('summary').click();

      await expect(bangla).toContainText(`${TAG} শিরোনাম fee`);
      await expect(bangla.locator('p[lang=bn]')).toBeVisible();
      await expect(page.locator('main h1')).toHaveText('Admission');

      await page.getByTestId('content-lang-en').click();
      await page.waitForURL('**/admission');
      await expect(rowOf(page, 'fee')).toBeVisible();

      await page.goto('/services?lang=bn');
      await expect(page.locator('main')).toContainText(`${TAG} শিরোনাম service`);

      await page.goto('/directory?q=Zubayerul');
      await page.getByTestId('content-lang-bn').click();
      await page.waitForURL(/q=Zubayerul.*lang=bn|lang=bn.*q=Zubayerul/);
      await expect(page.getByTestId('directory-row')).toContainText(
        'জুবায়েরুল করিমউদ্দিন',
      );
      await expect(page.getByTestId('directory-row')).toContainText('প্রভাষক');
    });

    test('the directory finds a misspelled name and a Bangla name', async ({
      page,
    }) => {
      const search = async (query: string) => {
        await page.goto('/directory');
        await page.getByTestId('directory-search').fill(query);
        await page.getByTestId('directory-search').press('Enter');
        await page.waitForURL(/q=/);

        await expect(page.getByTestId('directory-row')).toHaveCount(1);
        await expect(page.getByTestId('directory-row')).toContainText(
          /Zubayerul Karimuddin|জুবায়েরুল করিমউদ্দিন/,
        );
      };

      await test.step('one wrong letter', () => search('Zubayarul'));
      await test.step('another wrong letter', () => search('Karimudin'));
      await test.step('Bangla', () => search('করিমউদ্দিন'));
      await test.step('misspelled Bangla', () => search('করিমউদিন'));

      await test.step('the row shows office, source and date', async () => {
        const entry = page.getByTestId('directory-row');

        await expect(entry).toContainText(`${TAG} Office`);
        await expect(entry.getByTestId('content-source')).toHaveAttribute(
          'href',
          SOURCE,
        );
        await expect(entry.getByTestId('content-reviewed')).toBeVisible();
        await expect(
          entry.getByRole('link', { name: 'zubayerul@metrouni.edu.bd' }),
        ).toBeVisible();
      });

      await test.step('Bangla stays on through a search', async () => {
        await page.goto('/directory?lang=bn');
        await page.getByTestId('directory-search').fill('Zubayerul');
        await page.getByTestId('directory-search').press('Enter');
        await page.waitForURL(/q=Zubayerul/);
        await expect(page).toHaveURL(/lang=bn/);
      });

      await test.step('no match says so', async () => {
        await page.goto('/directory?q=qqqqqqqq');
        await expect(page.getByTestId('directory-no-match')).toBeVisible();
      });
    });

    test('with no search, the directory lists by office in pages', async ({
      page,
    }) => {
      await page.goto('/directory');

      await expect(page.getByTestId('directory-count')).toHaveText(
        '36 entries',
      );
      await expect(page.getByTestId('directory-row')).toHaveCount(30);
      await expect(page.locator('main h2').first()).toHaveText(
        `${TAG} Long Office`,
      );

      await page.getByTestId('directory-page-next').click();
      await page.waitForURL(/page=2/);

      await expect(page.getByTestId('directory-row')).toHaveCount(6);
      await expect(page.locator('main h2')).toHaveText([
        `${TAG} Long Office`,
        `${TAG} Office`,
      ]);
    });

    test('a broken link never breaks a screen', async ({ page }) => {
      await page.goto('/admission?lang=fr&page=abc');
      await expect(rowOf(page, 'fee')).toBeVisible();

      await page.goto('/directory?q=%00&lang=en&lang=bn&page=abc');
      await expect(page.getByTestId('directory-count')).toBeVisible();

      await page.goto(`/directory?q=${encodeURIComponent("%_ \\ ' *")}`);
      await expect(page.getByTestId('directory-no-match')).toBeVisible();

      await page.goto('/directory?page=9999');
      await expect(page.getByTestId('directory-no-match')).toBeVisible();
    });

    test('the bottom bar holds five items at 360 px, and nothing overflows', async ({
      page,
    }) => {
      await page.setViewportSize({ width: 360, height: 740 });

      for (const path of ['/admission', '/services?lang=bn', '/directory']) {
        await page.goto(path);

        for (const summary of await page.locator('summary').all()) {
          await summary.click();
        }

        expect(
          await page.evaluate(() => document.documentElement.scrollWidth),
        ).toBeLessThanOrEqual(360);
      }

      const labels = await page.evaluate(() => {
        return [
          ...document.querySelectorAll(
            'nav[aria-label="Main"] a[data-test^="nav-"]',
          ),
        ].map((link) => {
          const label = document.createRange();

          label.selectNodeContents(link.lastChild!);

          return {
            cell: link.getBoundingClientRect().width,
            label: label.getBoundingClientRect().width,
          };
        });
      });

      expect(labels).toHaveLength(5);

      for (const { cell, label } of labels) {
        expect(label).toBeLessThan(cell);
      }

      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
      ).toBeLessThanOrEqual(360);
    });
  });
});
