import { OrdersExtraApi } from '@api/orders-extra';
import { branchCode, inBranch } from '@api/branch-scope';
import { expect, test } from '@fixtures/index';
import { unique } from '@utils/unique';

const SHOTS = process.env.E2E_SHOTS ?? '/tmp/shots';
const VIEWPORTS = [
  { tag: '375', width: 375, height: 812 },
  { tag: '820', width: 820, height: 1180 },
  { tag: '1440', width: 1440, height: 900 },
];

test.describe('customer order page and 404 @layout @customer-link', () => {
  for (const { tag, width, height } of VIEWPORTS) {
    test(`customer order details match the app layout at ${tag}`, async ({ api, newContext }) => {
      const drink = await api.products.create({ price: 100 });
      const { link } = await api.customers.withLink();
      const order = await new OrdersExtraApi(api.client, api.orders).place(link.token, {
        items: [{ productId: drink.id, quantity: 2 }],
      });
      const page = await (await newContext({ width, height })).newPage();
      await page.goto(`/shop/${link.token}`);
      await page.getByRole('button', { name: /my orders/i }).locator('visible=true').first().click();
      await page.getByText(`#${order.orderNumber}`).locator('visible=true').first().click();

      const facts = page.locator('[data-order-facts]');
      await expect(facts).toBeVisible();
      await expect(facts).toContainText('Payment');
      await expect(facts).toContainText('Handover');

      const gutter = await page.locator('[data-order-details]').evaluate((el) => {
        const scroller = el.closest('.overflow-y-auto') as HTMLElement;
        const card = el.querySelector('section') as HTMLElement;
        const s = scroller.getBoundingClientRect();
        const c = card.getBoundingClientRect();
        return { left: c.left - s.left, right: s.right - c.right };
      });
      expect(gutter.left, 'card shadow is clipped on the left').toBeGreaterThanOrEqual(12);
      expect(gutter.right, 'card shadow is clipped on the right').toBeGreaterThanOrEqual(12);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
      await page.screenshot({ path: `${SHOTS}/customer-order-${tag}.png` });
    });

    for (const collapsed of width >= 640 ? [false, true] : [false]) {
      test(`customer sidebar and account menu match the staff app at ${tag}${width >= 640 ? (collapsed ? ' collapsed' : ' open') : ''}`, async ({ api, newContext }) => {
        await api.products.create({ price: 100 });
        const { link } = await api.customers.withLink();
        const page = await (await newContext({ width, height })).newPage();
        await page.goto(`/shop/${link.token}`);
        await expect(page.locator('app-search-input')).toBeVisible();

        let toggleName = 'Collapse sidebar';
        let menuHost = page.locator('aside.app-sidebar');
        let trigger = page.locator('[data-testid="sidebar-account"] > [role="button"]');
        if (width >= 640) {
          if (collapsed) {
            await page.getByRole('button', { name: 'Collapse sidebar' }).click();
            toggleName = 'Expand sidebar';
          }
          const aside = page.locator('aside.app-sidebar');
          await expect(aside).not.toContainText('POS');
          await expect(aside).not.toContainText('Ordering as');
          // Collapsed, the sidebar keeps the shop's logo mark and drops the name.
          await expect(aside.locator('[data-testid="sidebar-brand-mark"]')).toBeVisible();
          await expect(aside.locator('[data-testid="sidebar-brand"]')).toHaveCount(collapsed ? 0 : 1);
          const asideBox = (await aside.boundingBox())!;
          const triggerBox = (await trigger.boundingBox())!;
          expect(triggerBox.y + triggerBox.height, 'the account row sits at the bottom edge').toBeGreaterThan(asideBox.y + asideBox.height - 24);
          const toggleBox = (await page.getByRole('button', { name: toggleName }).boundingBox())!;
          expect(Math.min(toggleBox.width, toggleBox.height), 'the collapse button is big enough to tap').toBeGreaterThanOrEqual(32);
          if (!collapsed) {
            await expect(page.locator('[data-testid="sidebar-clock"]')).toHaveText(/\w{3}, \w{3} \d{1,2} · \d{1,2}:\d{2}:\d{2} [AP]M/);
            await expect(page.locator('[data-testid="sidebar-status"]')).toHaveText('Online');
          }
        } else {
          menuHost = page.locator('.navbar');
          trigger = page.locator('.navbar [role="button"].avatar');
          await expect(page.locator('.navbar')).not.toContainText('POS');
        }

        await trigger.click();
        const menu = menuHost.locator('app-profile-menu .dropdown-content');
        await expect(menu).toBeVisible();
        await page.waitForTimeout(300);
        const menuBox = (await menu.boundingBox())!;
        const triggerBox = (await trigger.boundingBox())!;
        expect(menuBox.x, 'the menu is not cut off at the left').toBeGreaterThanOrEqual(0);
        expect(menuBox.x + menuBox.width, 'the menu is not cut off at the right').toBeLessThanOrEqual(width);
        expect(menuBox.y, 'the menu is not cut off at the top').toBeGreaterThanOrEqual(0);
        if (width >= 640) {
          expect(menuBox.y + menuBox.height, 'the menu opens above the account row').toBeLessThanOrEqual(triggerBox.y + 1);
        }
        await expect(menu.locator('[data-testid="menu-styles"]')).toBeVisible();
        await expect(menu.locator('[data-testid="menu-version"]')).toHaveText(/^v\d+\.\d+\.\d+/);
        await expect(menu).not.toContainText('Logout');
        await expect(menu).not.toContainText('My Profile');
        await page.screenshot({ path: `${SHOTS}/customer-sidebar-${tag}${width >= 640 ? (collapsed ? '-collapsed' : '-open') : ''}.png` });
      });
    }

    for (const collapsed of width >= 640 ? [false, true] : [false]) {
      test(`a multi-branch shop's customer page names its branch at ${tag}${width >= 640 ? (collapsed ? ' collapsed' : ' open') : ''}`, async ({ api, newContext }) => {
        const branch = await api.branches.create(branchCode(), unique('Makati Ayala'));
        try {
          await api.products.create({ price: 100 });
          const customer = await api.customers.create();
          await api.customers.allowLinks(customer.id);
          const created = await api.client.call('admin', 'POST', `customers/${customer.id}/ordering-links`, {
            headers: inBranch(branch.id),
            body: {},
          });
          const link = (await created.json()) as { token: string };
          const page = await (await newContext({ width, height })).newPage();
          await page.goto(`/shop/${link.token}`);
          await expect(page.locator('app-search-input')).toBeVisible();

          if (collapsed) {
            await page.getByRole('button', { name: 'Collapse sidebar' }).click();
          }
          const chip = page.locator('[data-testid="shop-branch"]').locator('visible=true');
          await expect(chip).toBeVisible();
          await expect(chip).toContainText(branch.name);
          if (collapsed) {
            await expect(chip.locator('span.truncate')).toHaveCount(0);
          }
          const box = (await chip.boundingBox())!;
          expect(box.x).toBeGreaterThanOrEqual(0);
          expect(box.x + box.width, 'the branch is not cut off at the right').toBeLessThanOrEqual(width);
          expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
          await page.screenshot({ path: `${SHOTS}/customer-branch-${tag}${width >= 640 ? (collapsed ? '-collapsed' : '-open') : ''}.png` });
        } finally {
          await api.branches.closeQuietly(branch.id);
        }
      });
    }

    test(`the 404 page sends signed-out visitors to the login at ${tag}`, async ({ newContext }) => {
      const page = await (await newContext({ width, height })).newPage();
      await page.goto('/no-such-page');
      await expect(page.getByRole('heading', { name: '404' })).toBeVisible();
      const button = page.getByRole('link', { name: 'Go to Login' });
      await expect(button).toBeVisible();
      await page.screenshot({ path: `${SHOTS}/not-found-${tag}.png` });
      await button.click();
      await expect(page).toHaveURL(/\/login$/);
    });
  }
});
