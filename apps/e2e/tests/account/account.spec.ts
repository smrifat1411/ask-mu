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

    await page.waitForURL('**/chat');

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

test.describe('Password', () => {
  test('the current password is checked, then the new one signs in', async ({
    page,
  }) => {
    const auth = new AuthPageObject(page);
    const email = auth.createRandomEmail();
    const form = page.getByTestId('password-form');

    await auth.bootstrapUser({ email, name: 'Test User' });
    await auth.loginAsUser({ email, next: '/home/settings' });

    const fill = async (current: string, password: string, repeat: string) => {
      await form.getByTestId('password-current').fill(current);
      await form.getByTestId('password-password').fill(password);
      await form.getByTestId('password-repeat').fill(repeat);
      await form.getByTestId('password-submit').click();
    };

    await test.step('two different new passwords stop in the page', async () => {
      await fill('testingpassword', 'a new password', 'another one');
      await expect(form.getByText('are not the same')).toBeVisible();
    });

    await test.step('a wrong current password is refused', async () => {
      await fill('not my password', 'a new password', 'a new password');
      await expect(
        form.getByText('That is not your current password.'),
      ).toBeVisible();
    });

    await test.step('the right one changes it', async () => {
      await fill('testingpassword', 'a new password', 'a new password');
      await expect(page.getByText('Password changed.')).toBeVisible();
    });

    await test.step('the old password no longer signs in, the new one does', async () => {
      await page.context().clearCookies();
      await page.goto('/auth/sign-in');
      await auth.signIn({ email, password: 'testingpassword' });
      await expect(page.getByTestId('auth-error-message')).toBeVisible();

      await auth.loginAsUser({ email, password: 'a new password' });
    });
  });
});
