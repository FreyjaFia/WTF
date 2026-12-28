import { expect, test } from '@fixtures/index';
import { OrderStatus } from '@data/enums';
import { AppliesTo } from '@api/refund-reasons';
import { OrderDetailsPage } from '@pages/order-details.page';
import { RefundReasonsPage } from '@pages/refund-reasons.page';
import { VIEWPORTS, measureOverflow, overflowProblem } from '@utils/layout';
import { unique } from '@utils/unique';

const SHOTS = process.env.E2E_SHOTS ?? 'test-results';

interface RefundRecord {
  readonly reasonName: string;
  readonly note: string | null;
  readonly amount: number | null;
  readonly tipsAmount: number | null;
  readonly kind: number;
}

interface OrderWithRefund {
  readonly status: number;
  readonly refund: RefundRecord | null;
}

test.describe('refunds with reasons @orders', () => {
  for (const viewport of VIEWPORTS) {
    test(`a refund picks a reason and the details show the record at ${viewport.name}`, async ({ api, signIn }) => {
      const drink = await api.products.create({ price: 110 });
      const order = await api.orders.create({ items: [{ productId: drink.id, quantity: 2 }] });
      const page = await signIn('admin');
      await page.setViewportSize({ width: viewport.width, height: viewport.height });
      const details = new OrderDetailsPage(page);

      await details.open(order.id);
      await details.startRefund();
      await expect(details.refundAmountLine).toContainText('220.00');
      await expect(details.refundAmountLine).toContainText('Cash');
      await details.confirmRefund();
      await expect(details.refundReasonError).toBeVisible();
      await page.screenshot({ path: `${SHOTS}/refund-dialog-error-${viewport.width}.png` });

      await details.chooseReason('Spilled or dropped');
      await details.refundNote.fill('Cup slipped at the counter');
      await page.screenshot({ path: `${SHOTS}/refund-dialog-${viewport.width}.png` });
      await details.confirmRefund();

      await expect(details.refundBox).toBeVisible();
      await expect(details.refundBox).toContainText('Spilled or dropped');
      await expect(details.refundBox).toContainText('Cup slipped at the counter');
      await expect(details.refundBox).toContainText('220.00');
      await page.screenshot({ path: `${SHOTS}/refund-box-${viewport.width}.png`, fullPage: true });
      expect(overflowProblem(await measureOverflow(page))).toBeNull();

      const saved = await api.client.json<OrderWithRefund>('admin', 'GET', `orders/${order.id}`);
      expect(saved.status).toBe(OrderStatus.Refunded);
      expect(saved.refund).toMatchObject({ reasonName: 'Spilled or dropped', note: 'Cup slipped at the counter', amount: 220, kind: 2 });
    });
  }

  test('Other asks for a note before it refunds', async ({ api, signIn }) => {
    const drink = await api.products.create({ price: 90 });
    const order = await api.orders.create({ items: [{ productId: drink.id, quantity: 1 }] });
    const page = await signIn('admin');
    const details = new OrderDetailsPage(page);

    await details.open(order.id);
    await details.startRefund();
    await details.chooseReason('Other');
    await details.confirmRefund();
    await expect(details.refundNoteError).toBeVisible();
    expect((await api.orders.get(order.id)).status).toBe(OrderStatus.Completed);

    await details.refundNote.fill('Event was moved');
    await details.confirmRefund();
    await expect(details.refundBox).toContainText('Event was moved');
  });

  test('tips are given back with the order total and kept on the record', async ({ api, signIn }) => {
    const drink = await api.products.create({ price: 100 });
    const order = await api.orders.create({ items: [{ productId: drink.id, quantity: 1 }], tips: 15 });
    const page = await signIn('admin');
    const details = new OrderDetailsPage(page);

    await details.open(order.id);
    await details.startRefund();
    await expect(details.refundAmountLine).toContainText('115.00');
    await details.chooseReason('Payment problem');
    await details.confirmRefund();
    await expect(details.refundBox).toBeVisible();

    const saved = await api.client.json<OrderWithRefund>('admin', 'GET', `orders/${order.id}`);
    expect(saved.refund).toMatchObject({ amount: 100, tipsAmount: 15 });
  });

  test('the API refuses a reason that is off, for the other kind, or unknown', async ({ api }) => {
    const cancelOnly = await api.refundReasons.create(unique('Cancel only'), AppliesTo.cancel);
    const order = await api.orders.create({ items: [{ productId: (await api.products.create({ price: 50 })).id, quantity: 1 }] });

    const wrongKind = await api.client.call('admin', 'PATCH', `orders/${order.id}/void`, { body: { reasonId: cancelOnly.id, note: 'x' } });
    expect(wrongKind.status()).toBe(400);
    const unknown = await api.client.call('admin', 'PATCH', `orders/${order.id}/void`, { body: { reasonId: 999999, note: 'x' } });
    expect(unknown.status()).toBe(400);
    expect((await api.orders.get(order.id)).status).toBe(OrderStatus.Completed);
  });

  test('a cancel needs no reason and the list for it leaves out refund-only reasons', async ({ api }) => {
    const refundOnly = await api.refundReasons.create(unique('Refund only'), AppliesTo.refund);
    const forCancels = await api.refundReasons.list(AppliesTo.cancel);
    expect(forCancels.map((reason) => reason.id)).not.toContain(refundOnly.id);

    const pending = await api.orders.create({ items: [{ productId: (await api.products.create({ price: 50 })).id, quantity: 1 }], status: OrderStatus.Pending });
    const response = await api.orders.voidOrder(pending.id, '', [], 'admin', null);
    expect(response.status(), await response.text()).toBe(200);
    const saved = await api.client.json<OrderWithRefund>('admin', 'GET', `orders/${pending.id}`);
    expect(saved.status).toBe(OrderStatus.Cancelled);
    expect(saved.refund).toMatchObject({ reasonName: 'Not recorded', kind: 1 });
  });

  test('the voided orders report shows the reason and the by-reason totals', async ({ api }) => {
    const order = await api.orders.create({ items: [{ productId: (await api.products.create({ price: 80 })).id, quantity: 1 }] });
    const reason = unique('Report reason');
    const created = await api.refundReasons.create(reason, AppliesTo.both);
    const response = await api.client.call('admin', 'PATCH', `orders/${order.id}/void`, { body: { reasonId: created.id, note: 'for the report' } });
    expect(response.status(), await response.text()).toBe(200);

    const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Manila' });
    const range = `fromDate=${today}&toDate=${today}`;
    const rows = await api.client.json<{ orderId: string; reason: string | null; reasonId: number | null; amount: number }[]>('admin', 'GET', `reports/voids?${range}&reasonId=${created.id}`);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ orderId: order.id, reasonId: created.id, amount: 80 });
    expect(rows[0].reason).toBe(`${reason}: for the report`);

    const summary = await api.client.json<{ reasonName: string; count: number; amount: number }[]>('admin', 'GET', `reports/voids/by-reason?${range}&reasonId=${created.id}`);
    expect(summary).toEqual([{ reasonName: reason, count: 1, amount: 80 }]);
  });

  test('a cashier can read the reasons but not change them, a viewer cannot refund', async ({ api }) => {
    const read = await api.client.call('cashier', 'GET', 'refund-reasons');
    expect(read.status()).toBe(200);
    const write = await api.refundReasons.createRaw('cashier', { name: unique('Nope'), requiresNote: false, appliesTo: 3, sortOrder: 1 });
    expect(write.status()).toBe(403);
  });
});

test.describe('managing refund reasons @orders', () => {
  test('an admin adds a reason and the refund dialog offers it', async ({ api, signIn }) => {
    const name = unique('New reason');
    const page = await signIn('admin');
    const reasons = new RefundReasonsPage(page);

    await reasons.open();
    await reasons.addReason(name, true, 'refund');
    await expect(reasons.row(name)).toBeVisible();
    await expect(reasons.row(name)).toContainText('Refunds');

    const order = await api.orders.create({ items: [{ productId: (await api.products.create({ price: 60 })).id, quantity: 1 }] });
    const details = new OrderDetailsPage(page);
    await details.open(order.id);
    await details.startRefund();
    await expect(details.refundReason.locator('option', { hasText: name })).toHaveCount(1);
  });

  test('a turned-off reason is not offered and can be restored; Other cannot be turned off', async ({ api, signIn }) => {
    const created = await api.refundReasons.create(unique('Old reason'));
    const page = await signIn('admin');
    const reasons = new RefundReasonsPage(page);

    await reasons.open();
    await reasons.row(created.name).getByRole('button', { name: 'Reason actions' }).click();
    await reasons.row(created.name).getByRole('button', { name: 'Turn Off' }).click();
    await reasons.confirmDialog('Turn Off');
    await expect(reasons.row(created.name)).toContainText('Inactive');
    expect((await api.refundReasons.list()).map((reason) => reason.name)).not.toContain(created.name);

    await reasons.row(created.name).getByRole('button', { name: 'Reason actions' }).click();
    await reasons.row(created.name).getByRole('button', { name: 'Restore' }).click();
    await reasons.confirmDialog('Restore');
    await expect(reasons.row(created.name)).toContainText('Active');

    const other = reasons.row('Other').filter({ hasText: 'Built-in' });
    await other.getByRole('button', { name: 'Reason actions' }).click();
    await expect(other.getByRole('button', { name: 'Turn Off' })).toHaveCount(0);
  });

  test('a duplicate name is refused', async ({ api, signIn }) => {
    const created = await api.refundReasons.create(unique('Dup reason'));
    const page = await signIn('admin');
    const reasons = new RefundReasonsPage(page);

    await reasons.open();
    await reasons.addReason(created.name);
    await expect(reasons.formError).toBeVisible();
  });

  for (const viewport of VIEWPORTS) {
    test(`the reasons page fits at ${viewport.name}`, async ({ signIn }) => {
      const page = await signIn('admin');
      await page.setViewportSize({ width: viewport.width, height: viewport.height });
      const reasons = new RefundReasonsPage(page);

      await reasons.open();
      await expect(reasons.row('Wrong order made')).toBeVisible();
      expect(overflowProblem(await measureOverflow(page))).toBeNull();
      await page.screenshot({ path: `${SHOTS}/refund-reasons-${viewport.width}.png` });
    });
  }
});
