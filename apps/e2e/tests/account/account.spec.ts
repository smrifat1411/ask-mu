import { Page, expect, test } from '@playwright/test';

import { AuthPageObject } from '../authentication/auth.po';
import { AccountPageObject } from './account.po';

test.describe('Account Settings', () => {
  let account: AccountPageObject;
  let email: string;

  test.beforeEach(async ({ page }) => {
    const auth = new AuthPageObject(page);

    email = auth.createRandomEmail();

    await auth.bootstrapUser({
      email,
      password: 'testingpassword',
      name: 'Test User',
    });

    account = new AccountPageObject(page);

    await auth.loginAsUser({
      email,
      password: 'testingpassword',
      next: '/home/settings',
    });
  });

  test('user can update their profile name', async ({ page }) => {
    const name = 'John Doe';

    const request = account.updateName(name);

    const response = page.waitForResponse((resp) => {
      return resp.url().includes('accounts');
    });

    await Promise.all([request, response]);

    await page.reload();

    await expect(account.getProfileName()).toHaveValue(name);
  });
});

test.describe('Account Deletion', () => {
  async function signInAsNewUser(page: Page) {
    const auth = new AuthPageObject(page);
    const email = auth.createRandomEmail();

    await auth.bootstrapUser({
      email,
      password: 'testingpassword',
      name: 'Test User',
    });

    await auth.loginAsUser({ email, next: '/home/settings' });

    return { auth, email };
  }

  test('user can delete their own account', async ({ page }) => {
    const { auth, email } = await signInAsNewUser(page);
    const account = new AccountPageObject(page);

    await account.openDeleteDialog('DELETE');
    await account.getConfirmDeleteButton().click();

    await page.waitForURL('**/notices');

    await page.goto('/auth/sign-in');

    // sign in will now fail
    await auth.signIn({
      email,
      password: 'testingpassword',
    });

    await expect(page.getByTestId('auth-error-message')).toBeVisible();
  });

  test('a wrong word deletes nothing, on the page or on the server', async ({
    page,
  }) => {
    const { auth, email } = await signInAsNewUser(page);
    const account = new AccountPageObject(page);

    await account.openDeleteDialog('delete');

    await expect(account.getConfirmDeleteButton()).toBeDisabled();

    // The button is only a hint, so send the wrong word to the server anyway
    await page
      .getByTestId('delete-account-form')
      .evaluate((form: HTMLFormElement) => form.requestSubmit());

    await expect(page.getByTestId('delete-account-error')).toBeVisible();

    await page.context().clearCookies();

    await auth.loginAsUser({ email, next: '/home/settings' });
    await expect(account.getProfileName()).toHaveValue('Test User');
  });
});
