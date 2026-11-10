import { createClient } from '@supabase/supabase-js';

import { Page, expect } from '@playwright/test';

import { AuthPageObject } from '../authentication/auth.po';

// Local Supabase only: the well-known development secret key
const admin = createClient(
  'http://127.0.0.1:54321',
  'sb_secret_N7UND0UgjKTVK-Uodkm0Hg_xSvEMPvz',
);

export class AccountsPageObject {
  readonly auth: AuthPageObject;

  constructor(private readonly page: Page) {
    this.auth = new AuthPageObject(page);
  }

  async createAndLogin(name: string) {
    const email = this.auth.createRandomEmail();
    const { user } = await this.auth.bootstrapUser({ email, name });

    await this.auth.loginAsUser({ email });

    return { email, id: user.id };
  }

  async fillStudentForm(studentId: string, batch: string) {
    await this.page.getByTestId('onboarding-department').click();
    await this.page.getByTestId('onboarding-department-cse').click();
    await this.page.getByTestId('onboarding-student-id').fill(studentId);
    await this.page.getByTestId('onboarding-batch').fill(batch);
    await this.page.getByTestId('onboarding-consent').check();
    await this.page.getByTestId('onboarding-submit').click();
  }

  async expectStatus(status: string) {
    await expect(async () => {
      await this.page.goto('/home');
      await expect(
        this.page.getByTestId(`account-status-${status}`),
      ).toBeVisible({ timeout: 2000 });
    }).toPass();
  }

  static async setProfile(
    id: string,
    values: {
      role?: 'class_rep' | 'teacher' | 'staff' | 'admin';
      status: 'approved' | 'suspended';
      department?: 'cse';
      batch?: string;
      office?: string;
    },
  ) {
    const { error } = await admin
      .from('ask_mu_profiles')
      .update({ onboarded_at: new Date().toISOString(), ...values })
      .eq('account_id', id);

    if (error) {
      throw new Error(error.message);
    }
  }
}
