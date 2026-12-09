import { mkdirSync } from 'node:fs';
import { branchCode, inBranch } from '@api/branch-scope';
import { expect, test } from '@fixtures/index';
import { ROUTES } from '@data/routes';
import { BranchSwitcherPage } from '@pages/branch-switcher.page';
import { unique } from '@utils/unique';
import { VIEWPORTS } from '@utils/layout';

const SHOTS = process.env.E2E_VISUAL_SHOTS_DIR ?? '/tmp/shots';

test.describe('the branch of a customer link @branches @customer-link @layout', () => {
  for (const viewport of VIEWPORTS) {
    test(`${viewport.name}: a link follows the branch staff work in, the row names it and the customer page shows it`, async ({
      api,
      signIn,
      newContext,
    }) => {
      mkdirSync(SHOTS, { recursive: true });
      const branch = await api.branches.create(branchCode(), unique('Cebu IT Park'));
      try {
        const customer = await api.customers.create();
        await api.customers.allowLinks(customer.id);

        const page = await signIn('owner');
        await page.setViewportSize({ width: viewport.width, height: viewport.height });
        await page.goto(ROUTES.customerDetails(customer.id));
        const switcher = new BranchSwitcherPage(page);

        await switcher.open();
        await switcher.menu.locator('[data-testid="branch-option-all"]').click();
        await page.waitForLoadState('networkidle');
        await expect(page.getByRole('button', { name: 'Generate Link' })).toBeVisible();
        await expect(page.getByText('Choose a branch in the branch switcher to create a link for it.')).toBeVisible();

        await switcher.open();
        await switcher.option(branch.code).click();
        await page.waitForLoadState('networkidle');
        await expect(page.locator('[data-link-branch-hint]')).toContainText(branch.name);
        await page.screenshot({ path: `${SHOTS}/link-branch-hint-${viewport.width}.png` });

        await page.getByRole('button', { name: 'Generate Link' }).click();
        const chip = page.locator('[data-link-branch]').first();
        await expect(chip).toContainText(branch.name);
        const box = (await chip.boundingBox())!;
        expect(box.x + box.width, 'the branch chip is not cut off').toBeLessThanOrEqual(viewport.width);
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
        await page.screenshot({ path: `${SHOTS}/link-branch-row-${viewport.width}.png` });

        const listed = await api.client.call('admin', 'GET', `customers/${customer.id}/ordering-links`, { headers: inBranch(branch.id) });
        const links = (await listed.json()) as { branchName: string | null; token: string }[];
        const link = links.find((l) => l.branchName === branch.name);
        expect(link, 'the new link belongs to the branch that was selected').toBeTruthy();

        const customerPage = await (await newContext({ width: viewport.width, height: viewport.height })).newPage();
        await customerPage.goto(ROUTES.shop(link!.token));
        await expect(customerPage.locator('[data-testid="shop-branch"]').locator('visible=true')).toContainText(branch.name);
      } finally {
        await api.branches.closeQuietly(branch.id);
      }
    });
  }
});
