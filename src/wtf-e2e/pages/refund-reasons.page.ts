import { Locator, Page } from '@playwright/test';
import { ROUTES } from '@data/routes';
import { go } from '@utils/navigation';

export class RefundReasonsPage {
  public readonly heading: Locator;
  public readonly list: Locator;
  public readonly add: Locator;
  public readonly name: Locator;
  public readonly sortOrder: Locator;
  public readonly requiresNote: Locator;
  public readonly formError: Locator;
  public readonly appliesTo: Locator;

  public constructor(private readonly page: Page) {
    this.heading = page.getByRole('heading', { name: 'Refund Reasons' });
    this.list = page.getByTestId('refund-reason-list');
    this.add = page.getByTestId('add-refund-reason');
    this.name = page.locator('#refund-reason-name');
    this.sortOrder = page.locator('#refund-reason-order');
    this.requiresNote = page.getByRole('dialog').getByRole('checkbox');
    this.formError = page.getByRole('dialog').getByRole('alert');
    this.appliesTo = page.locator('#refund-reason-applies');
  }

  public async open(): Promise<void> {
    await go(this.page, ROUTES.refundReasons);
    await this.heading.waitFor();
  }

  public row(name: string): Locator {
    return this.list.locator('li').filter({ hasText: name });
  }

  public async addReason(name: string, requiresNote: boolean = false, appliesTo: 'both' | 'cancel' | 'refund' = 'both'): Promise<void> {
    await this.add.click();
    await this.name.fill(name);
    await this.appliesTo.selectOption({ label: appliesTo === 'both' ? 'Cancels and refunds' : appliesTo === 'cancel' ? 'Cancels only' : 'Refunds only' });
    if (requiresNote) {
      await this.requiresNote.check();
    }

    await this.page.getByRole('dialog').getByRole('button', { name: 'Add Reason' }).click();
  }

  public async confirmDialog(label: string): Promise<void> {
    await this.page.getByRole('dialog').getByRole('button', { name: label, exact: true }).click();
  }
}
