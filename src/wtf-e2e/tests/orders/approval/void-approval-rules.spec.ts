import { expect, test } from '@fixtures/index';
import { ApprovalShop, VOID_APPROVAL, VoidRequestRecord } from '@api/approval-shop';
import { OrderStatus } from '@data/enums';

interface RefundedOrder {
  readonly status: number;
  readonly refund: { readonly approvalMode: number; readonly approvedByName: string | null; readonly requestedByName: string } | null;
  readonly openVoidRequest: { readonly id: string } | null;
}

test.describe('manager approval for voids, the rules (API) @orders @approval', () => {
  test('with approval off a cashier refunds on their own, as before', async ({ request, platform }) => {
    const shop = await ApprovalShop.open(request, platform, VOID_APPROVAL.off);
    const cashier = await shop.cashier();
    const order = await shop.completedOrder(cashier.session);

    const refunded = await shop.voidWith(cashier.session, order.id, {});

    expect(refunded.ok(), await refunded.text()).toBeTruthy();
    const saved = await shop.owner.json<RefundedOrder>('GET', `orders/${order.id}`);
    expect(saved.status).toBe(OrderStatus.Refunded);
    expect(saved.refund?.approvalMode).toBe(0);
  });

  test('with approval on a cashier is told a manager must approve, and nothing changes', async ({ request, platform }) => {
    const shop = await ApprovalShop.open(request, platform);
    const cashier = await shop.cashier();
    const order = await shop.completedOrder(cashier.session);

    const refused = await shop.voidWith(cashier.session, order.id, {});

    expect(refused.status()).toBe(403);
    expect((await refused.json()).code).toBe('approval_required');
    expect((await shop.owner.json<RefundedOrder>('GET', `orders/${order.id}`)).status).toBe(OrderStatus.Completed);
  });

  test('owners and admins refund directly, without being asked', async ({ request, platform }) => {
    const shop = await ApprovalShop.open(request, platform);
    const manager = await shop.manager();
    const first = await shop.completedOrder(manager.session);
    const second = await shop.completedOrder(manager.session);

    expect((await shop.voidWith(manager.session, first.id, {})).ok()).toBeTruthy();
    expect((await shop.voidWith(shop.owner, second.id, {})).ok()).toBeTruthy();
    const saved = await shop.owner.json<RefundedOrder>('GET', `orders/${first.id}`);
    expect(saved.refund?.approvalMode).toBe(1);
  });

  test('refunds only mode lets a cashier cancel a pending order, refunds and cancels mode does not', async ({ request, platform }) => {
    const shop = await ApprovalShop.open(request, platform, VOID_APPROVAL.refunds);
    const cashier = await shop.cashier();
    const drink = await shop.product();
    const pending = await cashier.session.json<{ id: string }>('POST', 'orders', {
      customerId: null,
      items: [{ productId: drink.id, quantity: 1, addOns: [], specialInstructions: null, bundlePromotionId: null }],
      bundlePromotions: [],
      status: 1,
      paymentMethod: null,
      amountReceived: null,
      tips: null,
    });
    const reasons = await shop.owner.json<{ id: number }[]>('GET', 'refund-reasons?appliesTo=1');
    const body = { note: 'Changed their mind', notReturnedLineIds: [], reasonId: reasons[0].id };

    expect((await cashier.session.call('PATCH', `orders/${pending.id}/void`, body)).ok()).toBeTruthy();

    await shop.setMode(VOID_APPROVAL.refundsAndCancels);
    const another = await cashier.session.json<{ id: string }>('POST', 'orders', {
      customerId: null,
      items: [{ productId: drink.id, quantity: 1, addOns: [], specialInstructions: null, bundlePromotionId: null }],
      bundlePromotions: [],
      status: 1,
      paymentMethod: null,
      amountReceived: null,
      tips: null,
    });
    const refused = await cashier.session.call('PATCH', `orders/${another.id}/void`, body);
    expect(refused.status()).toBe(403);
    expect((await refused.json()).code).toBe('approval_required');
  });

  test('a manager who is here types their own name and password, and the record shows both people', async ({ request, platform }) => {
    const shop = await ApprovalShop.open(request, platform);
    const cashier = await shop.cashier('Joy');
    const manager = await shop.manager('Marco');
    const order = await shop.completedOrder(cashier.session);

    const refunded = await shop.voidWith(cashier.session, order.id, { approval: { username: manager.username, password: manager.password } });

    expect(refunded.ok(), await refunded.text()).toBeTruthy();
    const saved = await shop.owner.json<RefundedOrder>('GET', `orders/${order.id}`);
    expect(saved.status).toBe(OrderStatus.Refunded);
    expect(saved.refund).toMatchObject({ approvalMode: 2, approvedByName: 'Marco Reyes', requestedByName: 'Joy Reyes' });
  });

  test('a wrong password, an unknown name, a cashier and the person asking are all refused with the same answer', async ({ request, platform }) => {
    const shop = await ApprovalShop.open(request, platform);
    const cashier = await shop.cashier();
    const colleague = await shop.cashier();
    const manager = await shop.manager();
    const order = await shop.completedOrder(cashier.session);
    const attempts = [
      { username: manager.username, password: 'not-the-password' },
      { username: 'nobody-by-that-name', password: manager.password },
      { username: colleague.username, password: colleague.password },
      { username: cashier.username, password: cashier.password },
    ];
    const answers: string[] = [];

    for (const approval of attempts) {
      const response = await shop.voidWith(cashier.session, order.id, { approval });
      expect(response.status()).toBe(400);
      const body = await response.json();
      expect(body.code).toBe('approval_invalid');
      answers.push(body.message);
    }

    expect(new Set(answers).size).toBe(1);
    expect((await shop.owner.json<RefundedOrder>('GET', `orders/${order.id}`)).status).toBe(OrderStatus.Completed);
  });

  test('a manager from another shop cannot approve here', async ({ request, platform }) => {
    const shop = await ApprovalShop.open(request, platform);
    const elsewhere = await ApprovalShop.open(request, platform);
    const cashier = await shop.cashier();
    const stranger = await elsewhere.manager();
    const order = await shop.completedOrder(cashier.session);

    const refused = await shop.voidWith(cashier.session, order.id, { approval: { username: stranger.username, password: stranger.password } });

    expect(refused.status()).toBe(400);
    expect((await refused.json()).code).toBe('approval_invalid');
  });

  test('five wrong manager passwords lock that manager name, even for the right password', async ({ request, platform }) => {
    const shop = await ApprovalShop.open(request, platform);
    const cashier = await shop.cashier();
    const manager = await shop.manager();
    const order = await shop.completedOrder(cashier.session);

    for (let attempt = 0; attempt < 5; attempt++) {
      const wrong = await shop.voidWith(cashier.session, order.id, { approval: { username: manager.username, password: `wrong-${attempt}` } });
      // The fifth wrong password is the one that locks, and its answer already says so.
      expect(wrong.status()).toBe(attempt < 4 ? 400 : 429);
    }

    const locked = await shop.voidWith(cashier.session, order.id, { approval: { username: manager.username, password: manager.password } });
    expect(locked.status()).toBe(429);
    const body = await locked.json();
    expect(body.code).toBe('locked');
    expect(body.retryAfterSeconds).toBeGreaterThan(0);
    expect((await shop.owner.json<RefundedOrder>('GET', `orders/${order.id}`)).status).toBe(OrderStatus.Completed);
  });

  test('a manager approves a request: the refund runs at once and the record says approved by request', async ({ request, platform }) => {
    const shop = await ApprovalShop.open(request, platform);
    const cashier = await shop.cashier('Joy');
    const manager = await shop.manager('Marco');
    const order = await shop.completedOrder(cashier.session);
    const asked = await shop.ask(cashier.session, order.id);

    const waiting = await shop.owner.json<RefundedOrder>('GET', `orders/${order.id}`);
    expect(waiting.openVoidRequest?.id).toBe(asked.id);
    expect((await shop.ask(cashier.session, order.id)).id).toBe(asked.id);
    expect((await cashier.session.call('POST', `orders/void-requests/${asked.id}/approve`)).status()).toBe(403);
    const count = await manager.session.json<{ count: number }>('GET', 'orders/void-requests/count');
    expect(count.count).toBe(1);

    const approved = await manager.session.json<VoidRequestRecord>('POST', `orders/void-requests/${asked.id}/approve`);

    expect(approved.status).toBe(1);
    const saved = await shop.owner.json<RefundedOrder>('GET', `orders/${order.id}`);
    expect(saved.status).toBe(OrderStatus.Refunded);
    expect(saved.refund).toMatchObject({ approvalMode: 3, approvedByName: 'Marco Reyes', requestedByName: 'Joy Reyes' });
    expect((await manager.session.json<{ count: number }>('GET', 'orders/void-requests/count')).count).toBe(0);
  });

  test('a rejected request leaves the order alone and keeps the manager note, and the cashier is told', async ({ request, platform }) => {
    const shop = await ApprovalShop.open(request, platform);
    const cashier = await shop.cashier();
    const manager = await shop.manager();
    const order = await shop.completedOrder(cashier.session);
    const asked = await shop.ask(cashier.session, order.id);

    const rejected = await manager.session.json<VoidRequestRecord>('POST', `orders/void-requests/${asked.id}/reject`, { decisionNote: 'The drink was already served' });

    expect(rejected).toMatchObject({ status: 2, decisionNote: 'The drink was already served' });
    expect((await shop.owner.json<RefundedOrder>('GET', `orders/${order.id}`)).status).toBe(OrderStatus.Completed);
    const bell = await cashier.session.json<{ items: { kind: string; subjectId: string | null; path: string | null }[] }>('GET', 'notifications?kind=VoidDecided&pageSize=20');
    const row = bell.items.find((item) => item.subjectId === order.id);
    expect(row?.path).toBe(`/orders/details/${order.id}`);
    expect((await shop.ask(cashier.session, order.id)).id).not.toBe(asked.id);
  });

  test('the person who asked can cancel their request, and a decided request cannot be decided again', async ({ request, platform }) => {
    const shop = await ApprovalShop.open(request, platform);
    const cashier = await shop.cashier();
    const manager = await shop.manager();
    const order = await shop.completedOrder(cashier.session);
    const asked = await shop.ask(cashier.session, order.id);

    const cancelled = await cashier.session.json<VoidRequestRecord>('POST', `orders/void-requests/${asked.id}/cancel`);

    expect(cancelled.status).toBe(3);
    expect((await manager.session.call('POST', `orders/void-requests/${asked.id}/approve`)).ok()).toBeFalsy();
    expect((await shop.owner.json<RefundedOrder>('GET', `orders/${order.id}`)).openVoidRequest).toBeNull();
  });

  test('an order that changed after the request goes stale and is not refunded by the approval', async ({ request, platform }) => {
    const shop = await ApprovalShop.open(request, platform);
    const cashier = await shop.cashier();
    const manager = await shop.manager();
    const order = await shop.completedOrder(cashier.session);
    const asked = await shop.ask(cashier.session, order.id);
    expect((await shop.voidWith(shop.owner, order.id, {})).ok()).toBeTruthy();

    const late = await manager.session.call('POST', `orders/void-requests/${asked.id}/approve`);

    expect(late.ok()).toBeFalsy();
    expect(await late.text()).toMatch(/changed|already/i);
    const after = await manager.session.json<VoidRequestRecord>('GET', `orders/void-requests/${asked.id}`);
    expect([4, 5]).toContain(after.status);
  });

  test('a request lapses after the shop expiry time', async ({ request, platform }) => {
    const shop = await ApprovalShop.open(request, platform);
    await shop.setMode(VOID_APPROVAL.refunds, 15);
    const cashier = await shop.cashier();
    const order = await shop.completedOrder(cashier.session);
    const asked = await shop.ask(cashier.session, order.id);

    const record = await cashier.session.json<VoidRequestRecord & { expiresAt: string; requestedAt: string }>('GET', `orders/void-requests/${asked.id}`);

    const minutes = (Date.parse(record.expiresAt) - Date.parse(record.requestedAt)) / 60000;
    expect(Math.round(minutes)).toBe(15);
  });

  test('the shop setting is refused outside the allowed range and a cashier cannot change it', async ({ request, platform }) => {
    const shop = await ApprovalShop.open(request, platform);
    const cashier = await shop.cashier();
    const brand = await shop.owner.json<Record<string, unknown>>('GET', 'settings/brand');

    expect((await shop.owner.call('PUT', 'settings/brand', { ...brand, voidApprovalMode: 7 })).ok()).toBeFalsy();
    expect((await shop.owner.call('PUT', 'settings/brand', { ...brand, voidRequestExpiryMinutes: 1 })).ok()).toBeFalsy();
    expect((await cashier.session.call('PUT', 'settings/brand', { ...brand, voidApprovalMode: 0 })).ok()).toBeFalsy();
    const kept = await shop.owner.json<{ voidApprovalMode: number }>('GET', 'settings/brand');
    expect(kept.voidApprovalMode).toBe(VOID_APPROVAL.refunds);
  });
});
