import { Page } from '@playwright/test';
import { Api } from '@api/index';
import { ApiClient } from '@api/client';
import { branchCode, inBranch } from '@api/branch-scope';
import { OrdersExtraApi } from '@api/orders-extra';
import { expect, test } from '@fixtures/index';
import { OrderStatus } from '@data/enums';
import { ROUTES } from '@data/routes';
import { KitchenPage } from '@pages/kitchen.page';
import { NotificationBell } from '@pages/notification-bell.page';
import { VIEWPORTS } from '@utils/layout';
import { unique } from '@utils/unique';

test.describe.configure({ timeout: 180_000 });

interface BellRow {
  readonly kind: string;
  readonly path: string | null;
  readonly subjectId: string | null;
}

async function rowOf(api: Api, role: 'owner' | 'cashier' | 'kitchen', kind: string, orderId: string): Promise<BellRow | undefined> {
  const rows = (await api.client.json<{ items: BellRow[] }>(role, 'GET', `notifications?kind=${kind}&pageSize=100`)).items;
  return rows.find((row) => row.subjectId === orderId);
}

// The shop is shared with every other test, so its newest ten rows are not stable: the bell is shown the real row of this order.
async function showOnlyRowOf(page: Page, api: Api, role: 'owner' | 'cashier' | 'kitchen', kind: string, orderId: string): Promise<void> {
  type Rows = { items: BellRow[] };
  const rows = await api.client.json<Rows>(role, 'GET', `notifications?kind=${kind}&pageSize=100`);
  const mine = rows.items.filter((row) => row.subjectId === orderId);
  await page.route(/\/api\/notifications\?(?:.*&)?pageSize=10(?:&.*)?$/, (route) =>
    route.fulfill({ json: { ...rows, items: mine } }),
  );
}

// The label is "#7" in a one-branch shop and "MKT-0007" once any test in the shared shop adds a second branch.
async function clickRow(page: Page, title: RegExp, orderNumber: number | string): Promise<void> {
  const bell = new NotificationBell(page);
  await bell.open();
  await bell.panel.locator('[data-bell-item]').filter({ hasText: title }).filter({ hasText: typeof orderNumber === 'string' ? orderNumber : new RegExp(`(?:#|-0*)${orderNumber}\\b`) }).first().click();
}

async function linkOrder(api: Api) {
  const drink = await api.products.create({ price: 100 });
  const { link } = await api.customers.withLink();
  const extra = new OrdersExtraApi(api.client, api.orders);
  const order = await extra.place(link.token, { items: [{ productId: drink.id, quantity: 1 }] });
  return { drink, link, order, extra };
}

test.describe('every kind of bell row opens its own page with its own record @notifications @bell', () => {
  for (const viewport of VIEWPORTS) {
    test.describe(viewport.name, () => {
      test.use({ viewport: { width: viewport.width, height: viewport.height } });

      test('a customer chat message opens that order with the chat showing the message', async ({ api, signIn }) => {
        const { link, order, extra } = await linkOrder(api);
        const message = `Can you make it oat milk please ${order.orderNumber}`;
        expect((await extra.publicSend(link.token, order.id, message)).status()).toBe(200);
        await expect.poll(async () => (await rowOf(api, 'owner', 'OrderMessage', order.id))?.path).toBe(`/orders/details/${order.id}?chat=open`);

        const page = await signIn('owner', { landing: true });
        await showOnlyRowOf(page, api, 'owner', 'OrderMessage', order.id);
        await clickRow(page, /New message on order/, message);
        await expect(page).toHaveURL(new RegExp(`/orders/details/${order.id}`));
        await expect(page.getByText(message).first()).toBeVisible();
      });

      test('a new online order opens the orders list where it waits for approval', async ({ api, signIn }) => {
        const { order } = await linkOrder(api);
        await expect.poll(async () => (await rowOf(api, 'owner', 'OnlineOrder', order.id))?.path).toBe('/orders/list');

        const page = await signIn('owner', { landing: true });
        await showOnlyRowOf(page, api, 'owner', 'OnlineOrder', order.id);
        await clickRow(page, /New online order/, order.orderNumber);
        await expect(page).toHaveURL(/\/orders\/list/);
      });

      test('a refunded order opens its details with its own number', async ({ api, signIn }) => {
        const drink = await api.products.create({ price: 130 });
        const order = await api.orders.create({ items: [{ productId: drink.id, quantity: 1 }] });
        expect((await api.orders.voidOrder(order.id, 'Customer changed their mind')).ok()).toBe(true);
        await expect.poll(async () => (await rowOf(api, 'owner', 'OrderStatus', order.id))?.path).toBe(`/orders/details/${order.id}`);

        const page = await signIn('owner', { landing: true });
        await showOnlyRowOf(page, api, 'owner', 'OrderStatus', order.id);
        await clickRow(page, /Order (refunded|cancelled)/, order.orderNumber);
        await expect(page).toHaveURL(new RegExp(`/orders/details/${order.id}`));
        await expect(page.getByText(drink.name).first()).toBeVisible();
      });

      test('a new ticket opens the kitchen board with that ticket', async ({ api, signIn }) => {
        const drink = await api.products.create({ price: 90 });
        const order = await api.orders.create({ items: [{ productId: drink.id, quantity: 1 }] });
        await expect.poll(async () => (await rowOf(api, 'kitchen', 'KitchenTicket', order.id))?.path).toBe('/kitchen');

        const page = await signIn('kitchen', { landing: true });
        await showOnlyRowOf(page, api, 'kitchen', 'KitchenTicket', order.id);
        await clickRow(page, /Kitchen ticket/, drink.name);
        await expect(page).toHaveURL(/\/kitchen/);
        await expect(new KitchenPage(page).card(order.orderNumber)).toBeVisible();
      });

      test('a ready order opens its details for the counter', async ({ api, signIn }) => {
        const drink = await api.products.create({ price: 110 });
        const order = await api.orders.create({ items: [{ productId: drink.id, quantity: 1 }] });
        const kitchenPage = await signIn('kitchen');
        const board = new KitchenPage(kitchenPage);
        await board.open();
        await expect(board.card(order.orderNumber)).toBeVisible();
        for (let step = 0; step < 2; step++) {
          await Promise.all([
            kitchenPage.waitForResponse((r) => r.url().includes('/kitchen/') && r.request().method() !== 'GET' && r.ok()),
            board.advance(order.orderNumber),
          ]);
        }
        await expect.poll(async () => (await rowOf(api, 'owner', 'OrderReady', order.id))?.path).toBe(`/orders/details/${order.id}`);

        const page = await signIn('owner', { landing: true });
        await showOnlyRowOf(page, api, 'owner', 'OrderReady', order.id);
        await clickRow(page, /is ready/, order.orderNumber);
        await expect(page).toHaveURL(new RegExp(`/orders/details/${order.id}`));
        await expect(page.getByText(drink.name).first()).toBeVisible();
      });

      test('stock, waste, subscription, held-order and new-order rows open their own pages', async ({ api, signIn }) => {
        const item = await api.items.create();
        const drink = await api.products.create({ price: 120 });
        const order = await api.orders.create({ items: [{ productId: drink.id, quantity: 1 }] });
        const row = (kind: string, title: string, path: string, subjectId: string | null, index: number) => ({
          id: `00000000-0000-0000-0000-0000000001${index}0`,
          kind,
          severity: 'Info',
          title,
          body: title,
          path,
          subjectId,
          createdAt: new Date().toISOString(),
          isRead: false,
          reminderCount: 0,
        });
        const cases: ReadonlyArray<{ readonly title: string; readonly path: string; readonly kind: string; readonly subject: string | null; readonly url: RegExp; readonly seen: (page: Page) => Promise<void> }> = [
          { title: 'Low stock marker', kind: 'StockAlert', path: `/inventory/items/details/${item.id}`, subject: item.id, url: new RegExp(`/inventory/items/details/${item.id}`), seen: async (page) => expect(page.getByText(item.name).first()).toBeVisible() },
          { title: 'Waste review marker', kind: 'WasteReview', path: '/inventory/waste?status=PendingReview', subject: null, url: /\/inventory\/waste\?status=PendingReview/, seen: async (page) => expect(page.locator('main, app-root').first()).toBeVisible() },
          { title: 'Subscription marker', kind: 'Subscription', path: '/management/shop/plan', subject: null, url: /\/management\/shop\/plan/, seen: async (page) => expect(page.locator('main, app-root').first()).toBeVisible() },
          { title: 'Held orders marker', kind: 'HeldOrderReview', path: '/orders/attention/review?agedOnly=true', subject: null, url: /\/orders\/attention\/review/, seen: async (page) => expect(page.locator('main, app-root').first()).toBeVisible() },
          { title: 'New order created marker', kind: 'OrderCreated', path: `/orders/editor/${order.id}`, subject: order.id, url: new RegExp(`/orders/(editor|details)/${order.id}`), seen: async (page) => expect(page.getByText(drink.name).first()).toBeVisible() },
        ];
        const page = await signIn('owner', { landing: true });
        const rows = cases.map((c, index) => row(c.kind, c.title, c.path, c.subject, index));
        await page.route(/\/api\/notifications\?(?:.*&)?pageSize=10(?:&.*)?$/, (route) =>
          route.fulfill({ json: { items: rows, totalCount: rows.length, unreadCount: rows.length, unreadByKind: {} } }),
        );
        const bell = new NotificationBell(page);
        for (const c of cases) {
          await page.goto(ROUTES.dashboard);
          await bell.open();
          await bell.panel.locator('[data-bell-item]').filter({ hasText: c.title }).first().click();
          await expect(page, c.kind).toHaveURL(c.url);
          await c.seen(page);
        }
      });

      test('the kitchen change and stop rows open the board', async ({ signIn }) => {
        const page = await signIn('kitchen', { landing: true });
        const rows = ['KitchenChange', 'KitchenStop'].map((kind, index) => ({
          id: `00000000-0000-0000-0000-00000000000${index + 1}`,
          kind,
          severity: index === 0 ? 'Info' : 'Warning',
          title: index === 0 ? 'Order #7 changed' : 'Stop making order #8',
          body: index === 0 ? '+1 Croissant' : 'Rhea cancelled it at the counter.',
          path: '/kitchen',
          subjectId: null,
          createdAt: new Date().toISOString(),
          isRead: false,
          reminderCount: 0,
        }));
        await page.route(/\/api\/notifications\?(?:.*&)?pageSize=10(?:&.*)?$/, (route) =>
          route.fulfill({ json: { items: rows, totalCount: 2, unreadCount: 2, unreadByKind: { KitchenChange: 1, KitchenStop: 1 } } }),
        );
        const bell = new NotificationBell(page);
        for (const title of ['Order #7 changed', 'Stop making order #8']) {
          await page.goto(ROUTES.notifications);
          await bell.open();
          await bell.panel.locator('[data-bell-item]').filter({ hasText: title }).first().click();
          await expect(page).toHaveURL(/\/kitchen/);
        }
      });
    });
  }
});

test.describe('a bell row opens an order sold in another branch @notifications @bell', () => {
  test('the order details open while the person works in the main branch', async ({ api, signIn }) => {
    const branch = await api.branches.create(branchCode(), unique('Makati Ayala'));
    try {
      const drink = await api.products.create({ price: 140 });
      const created = await api.client.call('owner', 'POST', 'orders', {
        headers: inBranch(branch.id),
        body: api.orders.body({ items: [{ productId: drink.id, quantity: 1 }] }),
      });
      const order = await ApiClient.parse<{ id: string; orderNumber: number }>(created, 'create order in another branch');
      const row = {
        id: '00000000-0000-0000-0000-0000000002a0',
        kind: 'OrderCreated',
        severity: 'Info',
        title: 'New order created in another branch',
        body: `Order #${order.orderNumber}`,
        path: `/orders/details/${order.id}`,
        subjectId: order.id,
        createdAt: new Date().toISOString(),
        isRead: false,
        reminderCount: 0,
      };

      const page = await signIn('owner', { landing: true });
      await page.route(/\/api\/notifications\?(?:.*&)?pageSize=10(?:&.*)?$/, (route) =>
        route.fulfill({ json: { items: [row], totalCount: 1, unreadCount: 1, unreadByKind: {} } }),
      );
      const bell = new NotificationBell(page);
      await bell.open();
      await bell.panel.locator('[data-bell-item]').filter({ hasText: row.title }).first().click();
      await expect(page).toHaveURL(new RegExp(`/orders/details/${order.id}`));
      await expect(page.getByText(drink.name).first()).toBeVisible();
      await expect(page.getByText('Order not found')).toHaveCount(0);
    } finally {
      await api.branches.closeQuietly(branch.id);
    }
  });

  test('a pending order from another branch shows the loader, never an empty product list', async ({ api, signIn }) => {
    const branch = await api.branches.create(branchCode(), unique('Makati Ayala'));
    try {
      const drink = await api.products.create({ price: 95 });
      const created = await api.client.call('owner', 'POST', 'orders', {
        headers: inBranch(branch.id),
        body: api.orders.body({ status: OrderStatus.Pending, items: [{ productId: drink.id, quantity: 1 }] }),
      });
      const order = await ApiClient.parse<{ id: string; orderNumber: number }>(created, 'create pending order in another branch');
      const row = {
        id: '00000000-0000-0000-0000-0000000002b0',
        kind: 'OrderCreated',
        severity: 'Info',
        title: 'Pending order in another branch',
        body: `Order #${order.orderNumber}`,
        path: `/orders/editor/${order.id}`,
        subjectId: order.id,
        createdAt: new Date().toISOString(),
        isRead: false,
        reminderCount: 0,
      };

      const page = await signIn('owner', { landing: true });
      await page.route(/\/api\/notifications\?(?:.*&)?pageSize=10(?:&.*)?$/, (route) =>
        route.fulfill({ json: { items: [row], totalCount: 1, unreadCount: 1, unreadByKind: {} } }),
      );
      // Watches for the empty message on this page and, through sessionStorage, on the page the app reloads into.
      const watchEmptyList = () => {
        new MutationObserver(() => {
          if (document.body?.textContent?.includes('No products found')) {
            sessionStorage.setItem('sawEmptyList', 'yes');
          }
        }).observe(document, { childList: true, subtree: true, characterData: true });
      };
      await page.addInitScript(watchEmptyList);
      await page.evaluate(watchEmptyList);
      const bell = new NotificationBell(page);
      await bell.open();
      await bell.panel.locator('[data-bell-item]').filter({ hasText: row.title }).first().click();
      await expect(page).toHaveURL(new RegExp(`/orders/editor/${order.id}`));
      await expect(page.getByText(drink.name).first()).toBeVisible();
      const sawEmpty = await page.evaluate(() => sessionStorage.getItem('sawEmptyList') === 'yes');
      expect(sawEmpty, 'the empty product list flashed while the order loaded').toBe(false);
    } finally {
      await api.branches.closeQuietly(branch.id);
    }
  });

  test('a bell row that names another branch switches the app to that branch before it opens', async ({ api, signIn }) => {
    const branch = await api.branches.create(branchCode(), unique('Makati Ayala'));
    try {
      const row = {
        id: '00000000-0000-0000-0000-0000000002c0',
        kind: 'KitchenTicket',
        severity: 'Info',
        title: 'Kitchen ticket in another branch',
        body: '1x Latte',
        path: '/kitchen',
        subjectId: null,
        branchId: branch.id,
        createdAt: new Date().toISOString(),
        isRead: false,
        reminderCount: 0,
      };

      const page = await signIn('owner', { landing: true });
      await page.route(/\/api\/notifications\?(?:.*&)?pageSize=10(?:&.*)?$/, (route) =>
        route.fulfill({ json: { items: [row], totalCount: 1, unreadCount: 1, unreadByKind: {} } }),
      );
      const bell = new NotificationBell(page);
      await bell.open();
      await bell.panel.locator('[data-bell-item]').filter({ hasText: row.title }).first().click();
      await expect.poll(() => page.evaluate(() => localStorage.getItem('wtf_active_branch'))).toBe(branch.id);
    } finally {
      await api.branches.closeQuietly(branch.id);
    }
  });

  // The same click, started from every kind of page: the order that opens must be the one the row names, in the row's branch.
  const STARTING_PAGES: ReadonlyArray<{ readonly name: string; readonly path: (orderId: string) => string }> = [
    { name: 'order details', path: (id) => `/orders/details/${id}` },
    { name: 'order editor', path: (id) => `/orders/editor/${id}` },
    { name: 'order list', path: () => ROUTES.ordersList },
    { name: 'dashboard', path: () => ROUTES.dashboard },
  ];
  for (const start of STARTING_PAGES) {
    for (const where of ['another branch', 'the same branch'] as const) {
      test(`a bell row for an order in ${where} opens that order from the ${start.name}`, async ({ api, signIn }) => {
        const branch = await api.branches.create(branchCode(), unique('Makati Ayala'));
        try {
          const first = await api.products.create({ price: 80 });
          const second = await api.products.create({ price: 85 });
          const current = await api.orders.create({ status: OrderStatus.Pending, items: [{ productId: first.id, quantity: 1 }] }, 'owner');
          const targetResponse = await api.client.call('owner', 'POST', 'orders', {
            headers: where === 'another branch' ? inBranch(branch.id) : {},
            body: api.orders.body({ status: OrderStatus.Pending, items: [{ productId: second.id, quantity: 1 }] }),
          });
          const target = await ApiClient.parse<{ id: string; orderNumber: number; branchId: string }>(targetResponse, 'create the order the row names');
          const row = {
            id: '00000000-0000-0000-0000-0000000002d0',
            kind: 'OrderCreated',
            severity: 'Info',
            title: 'Row for the other order',
            body: `Order #${target.orderNumber}`,
            path: `/orders/editor/${target.id}`,
            subjectId: target.id,
            branchId: target.branchId,
            createdAt: new Date().toISOString(),
            isRead: false,
            reminderCount: 0,
          };

          const page = await signIn('owner', { landing: true });
          await page.route(/\/api\/notifications\?(?:.*&)?pageSize=10(?:&.*)?$/, (route) =>
            route.fulfill({ json: { items: [row], totalCount: 1, unreadCount: 1, unreadByKind: {} } }),
          );
          await page.goto(start.path(current.id));
          await expect(page.locator('app-root')).toBeVisible();
          const bell = new NotificationBell(page);
          await bell.open();
          await bell.panel.locator('[data-bell-item]').filter({ hasText: row.title }).first().click();

          await expect(page).toHaveURL(new RegExp(`/orders/editor/${target.id}`));
          await expect(page.getByText(second.name).first()).toBeVisible();
          await expect(page.getByTestId('cart-total').first(), 'the cart holds the order the row names, not the one that was open').toContainText('85.00');
          if (where === 'another branch') {
            await expect.poll(() => page.evaluate(() => localStorage.getItem('wtf_active_branch'))).toBe(branch.id);
          }
        } finally {
          await api.branches.closeQuietly(branch.id);
        }
      });
    }
  }
});
