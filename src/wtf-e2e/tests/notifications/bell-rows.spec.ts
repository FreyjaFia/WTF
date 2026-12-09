import { mkdirSync } from 'node:fs';
import { expect, test } from '@fixtures/index';
import { measureOverflow, overflowProblem, VIEWPORTS } from '@utils/layout';
import { KitchenPage } from '@pages/kitchen.page';

interface BellRow {
  readonly kind: string;
  readonly title: string;
  readonly body: string;
  readonly subjectId: string | null;
  readonly isRead: boolean;
}

const SHOTS = process.env.E2E_VISUAL_SHOTS_DIR ?? 'test-results/alerts';

test.describe('the bell holds what was pushed @notifications @bell', () => {
  test('a new order leaves one no-price ticket row for each person of the board, and none for the person who made it', async ({ api }) => {
    const drink = await api.products.create({ price: 140 });
    const order = await api.orders.create({ items: [{ productId: drink.id, quantity: 2 }] });

    const owner = (await api.client.json<{ items: BellRow[] }>('owner', 'GET', 'notifications?pageSize=100')).items;
    const ownerRow = owner.find((row) => row.subjectId === order.id && row.kind === 'KitchenTicket');
    expect(ownerRow, 'the owner works the board too, so gets the ticket').toBeDefined();
    expect(ownerRow!.isRead).toBe(false);
    expect(owner.some((row) => row.subjectId === order.id && row.kind === 'OrderCreated'), 'and not the price alert as well').toBe(false);

    const kitchen = (await api.client.json<{ items: BellRow[] }>('kitchen', 'GET', 'notifications?pageSize=100')).items;
    const ticket = kitchen.find((row) => row.subjectId === order.id && row.kind === 'KitchenTicket');
    expect(ticket, 'the cook gets the ticket').toBeDefined();
    expect(ticket!.body).toContain(drink.name);
    expect(`${ticket!.title} ${ticket!.body}`).not.toContain('140');
    expect(kitchen.some((row) => row.subjectId === order.id && row.kind === 'OrderCreated')).toBe(false);

    const maker = (await api.client.json<{ items: BellRow[] }>('cashier', 'GET', 'notifications?pageSize=100')).items;
    expect(maker.some((row) => row.subjectId === order.id), 'the person who made it is not told').toBe(false);
  });

  test('opening the kitchen board reads the ticket rows, so the bell count drops without touching the bell', async ({ api, signIn }) => {
    const drink = await api.products.create({ price: 95 });
    const order = await api.orders.create({ items: [{ productId: drink.id, quantity: 1 }] });
    // Other tests keep the kitchen board open in the same shop and read every ticket at once, so this ticket can already be read
    // by the time it is looked up: only that it exists can be checked before the board is opened here.
    const before = (await api.client.json<{ items: BellRow[] }>('kitchen', 'GET', 'notifications?pageSize=100')).items;
    expect(before.some((row) => row.subjectId === order.id && row.kind === 'KitchenTicket')).toBe(true);

    const page = await signIn('kitchen');
    const board = new KitchenPage(page);
    await board.open();
    await expect(board.card(order.orderNumber)).toBeVisible();

    await expect
      .poll(async () => {
        const rows = (await api.client.json<{ items: BellRow[] }>('kitchen', 'GET', 'notifications?pageSize=100')).items;
        return rows.find((row) => row.subjectId === order.id && row.kind === 'KitchenTicket')?.isRead;
      })
      .toBe(true);
  });

  test('a ticket that arrives while the board is open is read at once', async ({ api, signIn }) => {
    const page = await signIn('kitchen');
    const board = new KitchenPage(page);
    await board.open();
    const drink = await api.products.create({ price: 99 });
    const order = await api.orders.create({ items: [{ productId: drink.id, quantity: 1 }] });
    await expect(board.card(order.orderNumber)).toBeVisible();

    await expect
      .poll(async () => {
        const rows = (await api.client.json<{ items: BellRow[] }>('kitchen', 'GET', 'notifications?pageSize=100')).items;
        return rows.find((row) => row.subjectId === order.id && row.kind === 'KitchenTicket')?.isRead;
      })
      .toBe(true);
  });

  test('a muted group still leaves its bell rows', async ({ api }) => {
    await api.client.json('kitchen', 'PUT', 'notifications/alerts/kitchen', { muted: true });
    try {
      const drink = await api.products.create({ price: 80 });
      const order = await api.orders.create({ items: [{ productId: drink.id, quantity: 1 }] });
      const rows = (await api.client.json<{ items: BellRow[] }>('kitchen', 'GET', 'notifications?pageSize=100')).items;
      expect(rows.some((row) => row.subjectId === order.id && row.kind === 'KitchenTicket')).toBe(true);
    } finally {
      await api.client.json('kitchen', 'PUT', 'notifications/alerts/kitchen', { muted: false });
    }
  });

  test('the notifications page lists the ticket rows at every width', async ({ api, signIn }) => {
    mkdirSync(SHOTS, { recursive: true });
    const drink = await api.products.create({ price: 120 });
    await api.orders.create({ items: [{ productId: drink.id, quantity: 2 }] });
    const page = await signIn('kitchen');

    for (const viewport of VIEWPORTS) {
      await page.setViewportSize({ width: viewport.width, height: viewport.height });
      await page.goto('/notifications');
      await expect(page.getByText(/^Kitchen ticket (#\d+|[A-Z0-9]+-\d+)$/).first()).toBeVisible();
      expect(overflowProblem(await measureOverflow(page))).toBeNull();
      await page.screenshot({ path: `${SHOTS}/bell-rows-${viewport.width}.png` });
    }
  });
});
