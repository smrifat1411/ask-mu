import { expect, test } from '@playwright/test';

import { AUTH_STATES } from '../utils/auth-state';
import { AuthPageObject } from './auth.po';

test.describe('Middleware URL pattern routing', () => {
  test.describe('already-authenticated user visiting /auth/sign-in', () => {
    AuthPageObject.setupSession(AUTH_STATES.OWNER_USER);

    test('is redirected to /home by /auth middleware', async ({ page }) => {
      await page.goto('/auth/sign-in');

      // /home itself sends a person who has not onboarded on to /home/onboarding
      await page.waitForURL(/\/home(\/onboarding)?$/, { timeout: 10_000 });
      expect(page.url()).toContain('/home');
    });
  });
});
