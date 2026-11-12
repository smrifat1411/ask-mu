import { expect, test } from '@playwright/test';

import { AccountsPageObject } from './accounts.po';

const unique = () => `${Date.now()}`.slice(-9);

test.describe('Ask MU accounts', () => {
  test('a student onboards, a Class Rep approves, an admin suspends', async ({
    browser,
  }) => {
    const batch = `${Math.floor(Math.random() * 900) + 100}`;
    const studentId = `E2E-${unique()}`;

    const studentPage = await (await browser.newContext()).newPage();
    const student = new AccountsPageObject(studentPage);
    const { id } = await student.createAndLogin('Test Student');

    await test.step('first sign-in goes to onboarding', async () => {
      await studentPage.waitForURL('**/home/onboarding');
    });

    await test.step('invalid details are refused on the form', async () => {
      await student.fillStudentForm('x', 'abc');
      await expect(
        studentPage.getByText('Enter a valid Student ID'),
      ).toBeVisible();
      await expect(studentPage).toHaveURL(/onboarding/);
    });

    await test.step('valid details leave the student pending', async () => {
      await student.fillStudentForm(studentId, batch);

      // The Submitted sheet, with Doel's success, leads to Account
      const submitted = studentPage.getByTestId('onboarding-submitted');

      await expect(submitted).toBeVisible();
      await submitted.getByRole('link').click();
      await studentPage.waitForURL(/\/home$/);
      await expect(
        studentPage.getByTestId('account-status-pending'),
      ).toBeVisible();
    });

    await test.step('a pending student has no approvals page', async () => {
      // The status stays 200 because /home streams from loading.tsx
      await studentPage.goto('/home/approvals');
      await expect(studentPage.getByText('Page not found')).toBeVisible();
    });

    const repPage = await (await browser.newContext()).newPage();
    const rep = new AccountsPageObject(repPage);

    await test.step('the Class Rep of that batch approves', async () => {
      const email = rep.auth.createRandomEmail();
      const { user } = await rep.auth.bootstrapUser({
        email,
        name: 'Test Rep',
      });

      await AccountsPageObject.setProfile(user.id, {
        role: 'class_rep',
        status: 'approved',
        department: 'cse',
        batch,
      });

      await rep.auth.loginAsUser({ email });
      await repPage.getByTestId('approvals-link').click();
      await repPage.waitForURL('**/home/approvals');

      const card = repPage
        .getByTestId('approval-card')
        .filter({ hasText: studentId });
      await expect(card).toContainText('Test Student');
      await card.getByTestId('review-approve').click();
      await expect(repPage.getByTestId('approvals-empty')).toBeVisible();
    });

    await test.step('the student is approved', async () => {
      await student.expectStatus('approved');
    });

    await test.step('a second account cannot claim the approved ID', async () => {
      const otherPage = await (await browser.newContext()).newPage();
      const other = new AccountsPageObject(otherPage);

      await other.createAndLogin('Copycat');
      await otherPage.waitForURL('**/home/onboarding');
      await other.fillStudentForm(studentId, batch);

      await expect(otherPage.getByTestId('onboarding-error')).toContainText(
        'already linked',
      );
    });

    await test.step('suspension takes effect at the next request', async () => {
      await AccountsPageObject.setProfile(id, { status: 'suspended' });
      await student.expectStatus('suspended');
    });
  });
});
