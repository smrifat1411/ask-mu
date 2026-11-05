import { Page } from '@playwright/test';

import { AuthPageObject } from '../authentication/auth.po';

export class AccountPageObject {
  private readonly page: Page;
  public auth: AuthPageObject;

  constructor(page: Page) {
    this.page = page;
    this.auth = new AuthPageObject(page);
  }

  async updateName(name: string) {
    await this.page.fill('[data-test="update-account-name-form"] input', name);
    await this.page.click('[data-test="update-account-name-form"] button');
  }

  async openDeleteDialog(word: string) {
    await this.page.click('[data-test="delete-account-button"]');
    await this.page.fill('[data-test="delete-confirmation-input"]', word);
  }

  getConfirmDeleteButton() {
    return this.page.getByTestId('confirm-delete-account-button');
  }

  getProfileName() {
    return this.page.locator('[data-test="account-display-name"]');
  }
}
