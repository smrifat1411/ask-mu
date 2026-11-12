import { createClient } from '@supabase/supabase-js';

import test, { Page } from '@playwright/test';

import { AUTH_STATES } from '../utils/auth-state';

export class AuthPageObject {
  private readonly page: Page;

  constructor(page: Page) {
    this.page = page;
  }

  static setupSession(user: (typeof AUTH_STATES)[keyof typeof AUTH_STATES]) {
    test.use({ storageState: user });
  }

  goToSignIn(next?: string) {
    return this.page.goto(`/auth/sign-in${next ? `?next=${next}` : ''}`);
  }

  async signOut() {
    // The profile menu lives on the Account screen
    await this.page.goto('/home');

    const trigger = this.page.locator('[data-test="account-dropdown-trigger"]');

    await trigger.click();

    const signOutButton = this.page.locator(
      '[data-test="workspace-sign-out"], [data-test="account-dropdown-sign-out"]',
    );

    await signOutButton.click();
  }

  async signIn(params: { email: string; password: string }) {
    await this.page.waitForTimeout(100);

    await this.page.fill('input[name="email"]', params.email);
    await this.page.fill('input[name="password"]', params.password);
    await this.page.click('button[type="submit"]');
  }

  createRandomEmail() {
    const value = Math.random() * 10000000000000;

    return `${value.toFixed(0)}@makerkit.dev`;
  }

  async bootstrapUser({
    email,
    password,
    name,
  }: {
    email: string;
    password?: string;
    name: string;
  }) {
    const client = createClient(
      'http://127.0.0.1:54321',
      'sb_secret_N7UND0UgjKTVK-Uodkm0Hg_xSvEMPvz',
    );

    const { data, error } = await client.auth.admin.createUser({
      email,
      password: password || 'testingpassword',
      email_confirm: true,
      user_metadata: {
        name,
      },
    });

    if (error) {
      throw new Error(`Failed to create user: ${error.message}`);
    }

    return data;
  }

  async loginAsUser(params: {
    email: string;
    password?: string;
    next?: string;
  }) {
    await this.goToSignIn(params.next);

    await this.signIn({
      email: params.email,
      password: params.password || 'testingpassword',
    });

    await this.page.waitForURL(params.next ?? /\/home/);
  }
}
