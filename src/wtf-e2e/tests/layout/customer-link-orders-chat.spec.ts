import { mkdirSync } from 'node:fs';
import { OrdersExtraApi } from '@api/orders-extra';
import { expect, test } from '@fixtures/index';
import { ROUTES } from '@data/routes';
import { VIEWPORTS } from '@utils/layout';

const SHOTS = process.env.E2E_VISUAL_SHOTS_DIR ?? '/tmp/shots';

test.describe('customer link page with orders and a chat @customer-link @layout', () => {
  for (const viewport of VIEWPORTS) {
    test(`${viewport.name}: placed orders are listed and the shop reply shows in the chat`, async ({ api, newContext }) => {
      mkdirSync(SHOTS, { recursive: true });
      const extra = new OrdersExtraApi(api.client, api.orders);
      const drink = await api.products.create({ price: 120 });
      const { link } = await api.customers.withLink();
      const first = await extra.place(link.token, { items: [{ productId: drink.id, quantity: 2 }] });
      const second = await extra.place(link.token, { items: [{ productId: drink.id, quantity: 1 }] });
      await extra.publicSend(link.token, first.id, 'Can I pick this up at 5pm?');
      await extra.staffSend(first.id, 'Yes, 5pm works. See you then!');

      const page = await (await newContext({ width: viewport.width, height: viewport.height })).newPage();
      await page.goto(ROUTES.shopOrders(link.token));
      await expect(page.getByText(`#${first.orderNumber}`).locator('visible=true').first()).toBeVisible();
      await expect(page.getByText(`#${second.orderNumber}`).locator('visible=true').first()).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
      await page.screenshot({ path: `${SHOTS}/link-orders-${viewport.width}.png` });

      await page.getByText(`#${first.orderNumber}`).locator('visible=true').first().click();
      await page.locator('[data-chat-button]').locator('visible=true').first().click();
      await expect(page.locator('[data-public-chat]')).toContainText('Yes, 5pm works. See you then!');
      await expect(page.locator('[data-public-chat]')).toContainText('Can I pick this up at 5pm?');
      await page.screenshot({ path: `${SHOTS}/link-chat-${viewport.width}.png` });
    });
  }
});
