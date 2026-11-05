import { expect, test } from '@playwright/test';

import { AuthPageObject } from './auth.po';

test.describe('Auth flow', () => {
  test('a new user goes to onboarding after signing in', async ({ page }) => {
    const auth = new AuthPageObject(page);
    const email = auth.createRandomEmail();

    await auth.bootstrapUser({ email, name: 'New User' });
    await auth.goToSignIn();
    await auth.signIn({ email, password: 'testingpassword' });

    await page.waitForURL('**/home/onboarding');
  });

  test('a wrong password shows an error', async ({ page }) => {
    const auth = new AuthPageObject(page);

    await auth.goToSignIn();
    await auth.signIn({
      email: 'test@makerkit.dev',
      password: 'wrongpassword',
    });

    await expect(page.getByTestId('auth-error-message')).toBeVisible();
  });

  test('there is no sign-up or password reset page', async ({ page }) => {
    for (const path of ['/auth/sign-up', '/auth/password-reset']) {
      const response = await page.goto(path);

      expect(response?.status()).toBe(404);
    }
  });

  test('will sign out using the dropdown', async ({ page }) => {
    const auth = new AuthPageObject(page);

    await page.goto('/home/settings');

    await auth.signIn({
      email: 'test@makerkit.dev',
      password: 'testingpassword',
    });

    await page.waitForURL('/home/settings', {
      timeout: 5_000,
    });

    await auth.signOut();

    await page.waitForURL('**/notices');
  });
});

test.describe('Protected routes', () => {
  test('when logged out, redirects to the correct page after sign in', async ({
    page,
  }) => {
    const auth = new AuthPageObject(page);
    const path = '/home/settings';

    await page.goto(path);

    await auth.loginAsUser({
      email: 'test@makerkit.dev',
      next: path,
    });
  });

  test('will redirect to the sign-in page if not authenticated', async ({
    page,
  }) => {
    await page.goto('/home/settings');

    expect(page.url()).toContain('/auth/sign-in?next=/home/settings');
  });
});
