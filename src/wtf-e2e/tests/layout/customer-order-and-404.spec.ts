import { OrdersExtraApi } from '@api/orders-extra';
import { expect, test } from '@fixtures/index';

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
