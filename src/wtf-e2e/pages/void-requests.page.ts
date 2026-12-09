import { Locator, Page } from '@playwright/test';
import { ROUTES } from '@data/routes';
import { go } from '@utils/navigation';

export class VoidRequestsPage {
  public readonly heading: Locator;
  public readonly summary: Locator;
  public readonly empty: Locator;
  public readonly columns: Locator;
  public readonly filtersButton: Locator;
  public readonly dialog: Locator;
  public readonly approve: Locator;
  public readonly reject: Locator;
  public readonly rejectNote: Locator;
  public readonly rejectConfirm: Locator;
  public readonly tab: Locator;

  public constructor(private readonly page: Page) {
    this.heading = page.getByRole('heading', { name: 'Void requests', exact: true });
    this.summary = page.getByTestId('void-summary');
    this.empty = page.getByTestId('void-empty');
    this.columns = page.getByTestId('void-columns');
    this.filtersButton = page.locator('[data-filters-button]').first();
    this.dialog = page.getByTestId('void-request-dialog');
    this.approve = page.getByTestId('void-approve');
    this.reject = page.getByTestId('void-reject');
    this.rejectNote = page.getByTestId('void-decision-note');
    this.rejectConfirm = page.getByTestId('void-reject-confirm');
    this.tab = page.getByTestId('attention-tab-void-requests');
  }

  public async open(): Promise<void> {
    await go(this.page, `${ROUTES.needsAttention}/void-requests`);
    await this.heading.waitFor();
  }

  public row(orderNumber: number): Locator {
    return this.page.getByTestId(`void-request-${orderNumber}`);
  }

  public async openRequest(orderNumber: number): Promise<void> {
    await this.row(orderNumber).click();
    await this.dialog.waitFor();
  }

  public async openFilters(): Promise<void> {
    await this.filtersButton.click();
    await this.page.getByText('Void Request Filters').waitFor();
  }
}
