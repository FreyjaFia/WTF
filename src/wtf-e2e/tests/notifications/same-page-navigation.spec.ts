import { Page } from '@playwright/test';
import { expect, test } from '@fixtures/index';
import { ROUTES } from '@data/routes';
import { NotificationBell } from '@pages/notification-bell.page';
import { unique } from '@utils/unique';
import { VIEWPORTS } from '@utils/layout';

// What a notification, a bell row or a pushed link does inside the open app: the router moves to another address.
async function goInApp(page: Page, url: string): Promise<void> {
  await page.evaluate((target) => {
    history.pushState({}, '', target);
    window.dispatchEvent(new PopStateEvent('popstate', { state: {} }));
  }, url);
}

const SCREENS: ReadonlyArray<{ readonly name: string; readonly path: (id: string) => string }> = [
  { name: 'order details', path: (id) => ROUTES.orderDetails(id) },
  { name: 'order editor', path: (id) => `/orders/editor/${id}` },
];

test.describe('a detail page follows its address @notifications @bell', () => {
  for (const viewport of VIEWPORTS) {
    test(`clicking the bell row of another order while on an order shows that order, ${viewport.name}`, async ({ api, signIn }) => {
      const first = await api.products.create({ name: unique('Spanish Latte'), price: 150 });
      const second = await api.products.create({ name: unique('Ube Cold Brew'), price: 170 });
      const orderA = await api.orders.create({ items: [{ productId: first.id, quantity: 1 }] });
      const orderB = await api.orders.create({ items: [{ productId: second.id, quantity: 1 }] });
      expect((await api.orders.voidOrder(orderA.id, 'Customer changed their mind')).ok()).toBe(true);
      expect((await api.orders.voidOrder(orderB.id, 'Wrong drink was rung up')).ok()).toBe(true);

      const page = await signIn('owner', { landing: true });
      await page.setViewportSize({ width: viewport.width, height: viewport.height });
      // The shop is shared with every other test, so its newest ten rows are not stable. Show the bell the real rows of these two orders.
      type Rows = { items: Array<{ subjectId: string | null }> };
      const ownRows = async (): Promise<{ rows: Rows; mine: Rows['items'] }> => {
        const rows = await api.client.json<Rows>('owner', 'GET', 'notifications?kind=OrderStatus&pageSize=100');
        return { rows, mine: rows.items.filter((row) => row.subjectId === orderA.id || row.subjectId === orderB.id) };
      };
      await expect.poll(async () => (await ownRows()).mine.length).toBe(2);
      const { rows, mine } = await ownRows();
      // The order label changes once another test gives the shop a second branch, so the rows are told apart by their own text.
      const markerA = unique('Counter A');
      const markerB = unique('Counter B');
      await page.route(/\/api\/notifications\?(?:.*&)?pageSize=10(?:&.*)?$/, (route) =>
        route.fulfill({ json: { ...rows, items: mine.map((row) => ({ ...row, body: `Order ${row.subjectId === orderA.id ? markerA : markerB}` })) } }),
      );
      const bell = new NotificationBell(page);

      await bell.open();
      await bell.panel.locator('[data-bell-item]').filter({ hasText: /refunded/i }).filter({ hasText: markerA }).first().click();
      await expect(page).toHaveURL(new RegExp(orderA.id));
      await expect(page.getByText(first.name).first()).toBeVisible();

      await bell.open();
      await bell.panel.locator('[data-bell-item]').filter({ hasText: /refunded/i }).filter({ hasText: markerB }).first().click();
      await expect(page).toHaveURL(new RegExp(orderB.id));
      await expect(page.getByText(second.name).first()).toBeVisible();
      await expect(page.getByText(first.name)).toHaveCount(0);
    });
  }

  for (const screen of SCREENS) {
    for (const viewport of VIEWPORTS) {
      test(`${screen.name}: moving to another order replaces the order on screen, ${viewport.name}`, async ({ api, signIn }) => {
        const first = await api.products.create({ name: unique('Spanish Latte'), price: 150 });
        const second = await api.products.create({ name: unique('Ube Cold Brew'), price: 170 });
        const orderA = await api.orders.create({ items: [{ productId: first.id, quantity: 1 }] });
        const orderB = await api.orders.create({ items: [{ productId: second.id, quantity: 1 }] });

        const page = await signIn('admin');
        await page.setViewportSize({ width: viewport.width, height: viewport.height });
        await page.goto(screen.path(orderA.id));
        await expect(page.getByText(first.name).first()).toBeVisible();

        await goInApp(page, screen.path(orderB.id));
        await expect(page.getByText(second.name).first()).toBeVisible();
        await expect(page.getByText(first.name)).toHaveCount(0);

        // The editor asks before leaving, so only the read-only page is walked back and forward.
        if (screen.name !== 'order details') {
          return;
        }

        await page.goBack();
        await expect(page.getByText(first.name).first()).toBeVisible();
        await expect(page.getByText(second.name)).toHaveCount(0);

        await page.goForward();
        await expect(page.getByText(second.name).first()).toBeVisible();
        await expect(page.getByText(first.name)).toHaveCount(0);
      });
    }
  }
});
