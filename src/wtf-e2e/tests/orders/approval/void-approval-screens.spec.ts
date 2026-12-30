import { mkdirSync } from 'node:fs';
import { Page } from '@playwright/test';
import { ApprovalShop, ShopPerson, VOID_APPROVAL } from '@api/approval-shop';
import { branchCode, inBranch } from '@api/branch-scope';
import { expect, test } from '@fixtures/index';
import { OrderStatus } from '@data/enums';
import { BRANCH_KEY } from '@utils/branch-ui';
import { NotificationBell } from '@pages/notification-bell.page';
import { OrderDetailsPage } from '@pages/order-details.page';
import { VoidRequestsPage } from '@pages/void-requests.page';
import { VIEWPORTS, measureOverflow, overflowProblem } from '@utils/layout';

const SHOTS = process.env.E2E_SHOTS ?? 'test-results';

test.beforeAll(() => {
  mkdirSync(SHOTS, { recursive: true });
});

test.describe('manager approval for voids, on screen @orders @approval', () => {
  async function pageFor(
    newContext: (options?: { width?: number; height?: number }) => Promise<import('@playwright/test').BrowserContext>,
    person: ShopPerson,
    viewport: { width: number; height: number },
    storedBranch?: string,
  ): Promise<Page> {
    const context = await newContext({ width: viewport.width, height: viewport.height });
    await context.addInitScript(
      ([token, refresh, branch, key]) => {
        if (sessionStorage.getItem('approval-seeded')) {
          return;
        }

        sessionStorage.setItem('approval-seeded', '1');
        localStorage.setItem('token', token);
        localStorage.setItem('refreshToken', refresh);
        if (branch) {
          localStorage.setItem(key, branch);
        }
      },
      [person.session.accessToken, person.session.refreshToken, storedBranch ?? '', BRANCH_KEY],
    );
    return context.newPage();
  }

  for (const viewport of VIEWPORTS) {
    test.describe(viewport.name, () => {
      test(`a cashier asks a manager on the spot: wrong password is refused, the right one refunds at ${viewport.name}`, async ({ request, platform, newContext }) => {
        const shop = await ApprovalShop.open(request, platform);
        const cashier = await shop.cashier('Joy');
        const manager = await shop.manager('Marco');
        const order = await shop.completedOrder(cashier.session, 150);
        const page = await pageFor(newContext, cashier, viewport);
        const details = new OrderDetailsPage(page);

        await details.open(order.id);
        await details.startRefund();
        await expect(details.refundDialog.getByRole('button', { name: 'Manager is here', exact: true })).toBeVisible();
        await expect(details.refundDialog.getByTestId('ask-manager')).toBeVisible();
        await expect(details.refundDialog.getByTestId('refund-needs-approval')).toBeVisible();
        await expect(details.refundDialog.getByRole('button', { name: 'Refund Order', exact: true })).toHaveCount(0);
        await details.refundDialog.getByRole('button', { name: 'Manager is here' }).click();
        await expect(details.refundReasonError).toBeVisible();
        await page.screenshot({ path: `${SHOTS}/a2-refund-dialog-${viewport.width}.png` });

        await details.chooseReason('Spilled or dropped');
        await details.refundNote.fill('Cup slipped at the counter');
        await details.refundDialog.getByRole('button', { name: 'Manager is here' }).click();
        const approval = page.getByTestId('manager-approval-dialog');
        await expect(approval).toBeVisible();
        await approval.getByTestId('manager-username').fill(manager.username);
        await approval.getByTestId('manager-password').fill('definitely-wrong');
        await page.getByRole('button', { name: 'Approve refund' }).click();
        await expect(page.getByTestId('manager-error')).toContainText('wrong, or they cannot approve');
        await page.screenshot({ path: `${SHOTS}/a2-manager-dialog-error-${viewport.width}.png` });
        expect((await shop.owner.json<{ status: number }>('GET', `orders/${order.id}`)).status).toBe(OrderStatus.Completed);

        await approval.getByTestId('manager-password').fill(manager.password);
        await page.getByRole('button', { name: 'Approve refund' }).click();

        await expect(details.refundBox).toBeVisible();
        await expect(details.refundBox).toContainText('Marco Reyes');
        await expect(details.refundBox).toContainText('Spilled or dropped');
        await page.screenshot({ path: `${SHOTS}/a2-refund-box-approved-${viewport.width}.png`, fullPage: true });
        expect(overflowProblem(await measureOverflow(page))).toBeNull();
      });

      test(`a cashier sends a request, a manager approves it from the Void requests list at ${viewport.name}`, async ({ request, platform, newContext }) => {
        const shop = await ApprovalShop.open(request, platform);
        const cashier = await shop.cashier('Joy');
        const manager = await shop.manager('Marco');
        const order = await shop.completedOrder(cashier.session, 180);
        const cashierPage = await pageFor(newContext, cashier, viewport);
        const details = new OrderDetailsPage(cashierPage);

        await details.open(order.id);
        await details.startRefund();
        await details.chooseReason('Quality or taste complaint');
        await details.refundNote.fill('Iced latte tasted burnt');
        await details.refundDialog.getByTestId('ask-manager').click();
        await expect(cashierPage.getByTestId('void-waiting')).toBeVisible();
        await expect(cashierPage.getByTestId('void-cancel-request').first()).toBeVisible();
        await cashierPage.screenshot({ path: `${SHOTS}/a2-waiting-${viewport.width}.png`, fullPage: true });

        const managerPage = await pageFor(newContext, manager, viewport);
        const list = new VoidRequestsPage(managerPage);
        await managerPage.goto('/orders/attention');
        await expect(list.tab).toContainText('1');
        await list.tab.click();
        await list.heading.waitFor();
        await expect(list.row(order.orderNumber)).toContainText('Quality or taste complaint');
        await expect(list.row(order.orderNumber)).toContainText('Joy Reyes');
        await expect(list.summary).toContainText('1 waiting');
        await managerPage.screenshot({ path: `${SHOTS}/a2-void-requests-${viewport.width}.png`, fullPage: true });
        expect(overflowProblem(await measureOverflow(managerPage))).toBeNull();

        await list.openRequest(order.orderNumber);
        await expect(list.dialog).toContainText('Iced latte tasted burnt');
        await managerPage.screenshot({ path: `${SHOTS}/a2-void-request-dialog-${viewport.width}.png` });
        await list.approve.click();
        await expect(list.dialog).toBeHidden();
        await expect(list.empty).toBeVisible();
        await expect(list.tab.locator('span.rounded-full')).toHaveCount(0);

        await cashierPage.reload();
        await expect(new OrderDetailsPage(cashierPage).refundBox).toContainText('Marco Reyes');
        const saved = await shop.owner.json<{ status: number; refund: { approvalMode: number } }>('GET', `orders/${order.id}`);
        expect(saved.status).toBe(OrderStatus.Refunded);
        expect(saved.refund.approvalMode).toBe(3);
      });

      test(`a manager rejects with a note, the cashier gets a bell row, and a cashier can withdraw a request at ${viewport.name}`, async ({ request, platform, newContext }) => {
        const shop = await ApprovalShop.open(request, platform);
        const cashier = await shop.cashier('Joy');
        const manager = await shop.manager('Marco');
        const rejected = await shop.completedOrder(cashier.session, 95);
        const withdrawn = await shop.completedOrder(cashier.session, 105);
        await shop.ask(cashier.session, rejected.id, 'Customer left before it was made');
        await shop.ask(cashier.session, withdrawn.id, 'Duplicate charge');

        const managerPage = await pageFor(newContext, manager, viewport);
        const list = new VoidRequestsPage(managerPage);
        await list.open();
        await list.openRequest(rejected.orderNumber);
        await list.reject.click();
        await list.rejectConfirm.click();
        await expect(managerPage.getByTestId('void-decision-note-error')).toBeVisible();
        await managerPage.screenshot({ path: `${SHOTS}/a2-reject-note-${viewport.width}.png` });
        await list.rejectNote.fill('The drink was already served');
        await list.rejectConfirm.click();
        await expect(list.dialog).toBeHidden();
        await expect(list.row(rejected.orderNumber)).toHaveCount(0);

        const cashierPage = await pageFor(newContext, cashier, viewport);
        await cashierPage.goto('/orders/editor');
        const bell = new NotificationBell(cashierPage);
        await bell.open();
        await expect(bell.panel.locator('[data-bell-item]').filter({ hasText: 'Refund not approved' }).first()).toContainText('The drink was already served');
        await cashierPage.screenshot({ path: `${SHOTS}/a2-bell-rejected-${viewport.width}.png` });

        const details = new OrderDetailsPage(cashierPage);
        await details.open(withdrawn.id);
        await cashierPage.getByTestId('void-cancel-request').first().click();
        await expect(cashierPage.getByTestId('void-waiting')).toHaveCount(0);
        await expect(details.refundButton).toBeVisible();
        const after = await shop.owner.json<{ status: number; openVoidRequest: unknown }>('GET', `orders/${withdrawn.id}`);
        expect(after.status).toBe(OrderStatus.Completed);
        expect(after.openVoidRequest).toBeNull();
      });
    });
  }

  test('an owner and an admin see the plain Refund Order button, never the manager buttons', async ({ request, platform, newContext }) => {
    const shop = await ApprovalShop.open(request, platform);
    const admin = await shop.manager();
    const order = await shop.completedOrder(admin.session);
    const page = await pageFor(newContext, admin, VIEWPORTS[2]);
    const details = new OrderDetailsPage(page);

    await details.open(order.id);
    await details.startRefund();

    await expect(details.refundDialog.getByRole('button', { name: 'Refund Order', exact: true })).toBeVisible();
    await expect(details.refundDialog.getByTestId('ask-manager')).toHaveCount(0);
    await expect(details.refundDialog.getByRole('button', { name: 'Manager is here' })).toHaveCount(0);
  });

  test('with approval off the cashier sees the plain Refund Order button too', async ({ request, platform, newContext }) => {
    const shop = await ApprovalShop.open(request, platform, VOID_APPROVAL.off);
    const cashier = await shop.cashier();
    const order = await shop.completedOrder(cashier.session);
    const page = await pageFor(newContext, cashier, VIEWPORTS[2]);
    const details = new OrderDetailsPage(page);

    await details.open(order.id);
    await details.startRefund();

    await expect(details.refundDialog.getByRole('button', { name: 'Refund Order', exact: true })).toBeVisible();
    await expect(details.refundDialog.getByTestId('ask-manager')).toHaveCount(0);
    await expect(page.getByTestId('attention-tab-void-requests')).toHaveCount(0);
  });

  test('five wrong manager passwords on screen show the lock message', async ({ request, platform, newContext }) => {
    const shop = await ApprovalShop.open(request, platform);
    const cashier = await shop.cashier();
    const manager = await shop.manager();
    const order = await shop.completedOrder(cashier.session);
    const page = await pageFor(newContext, cashier, VIEWPORTS[2]);
    const details = new OrderDetailsPage(page);

    await details.open(order.id);
    await details.startRefund();
    await details.chooseReason('Spilled or dropped');
    await details.refundNote.fill('Dropped');
    await details.refundDialog.getByRole('button', { name: 'Manager is here' }).click();
    const approval = page.getByTestId('manager-approval-dialog');
    await approval.getByTestId('manager-username').fill(manager.username);
    for (let attempt = 0; attempt < 5; attempt++) {
      await approval.getByTestId('manager-password').fill(`wrong-${attempt}`);
      await page.getByRole('button', { name: 'Approve refund' }).click();
      await expect(page.getByTestId('manager-error')).toBeVisible();
    }

    await expect(page.getByTestId('manager-error')).toContainText('locked');
    await approval.getByTestId('manager-password').fill(manager.password);
    await page.getByRole('button', { name: 'Approve refund' }).click();
    await expect(page.getByTestId('manager-error')).toContainText('locked');
    await page.screenshot({ path: `${SHOTS}/a2-manager-locked-1440.png` });
    expect((await shop.owner.json<{ status: number }>('GET', `orders/${order.id}`)).status).toBe(OrderStatus.Completed);
  });

  test('the owner switches approval on in Management > Shop and a cashier is asked from then on', async ({ request, platform, newContext }) => {
    const shop = await ApprovalShop.open(request, platform, VOID_APPROVAL.off);
    const cashier = await shop.cashier();
    const owner = { ...cashier, session: shop.owner } as ShopPerson;
    const page = await pageFor(newContext, owner, VIEWPORTS[2]);

    await page.goto('/management/shop/branding');
    const mode = page.getByTestId('brand-voidApprovalMode');
    await expect(mode).toBeVisible();
    await expect(page.getByTestId('brand-voidRequestExpiryMinutes')).toHaveCount(0);
    await mode.selectOption({ label: 'Refunds and cancels' });
    await expect(page.getByTestId('brand-voidRequestExpiryMinutes')).toBeVisible();
    await page.getByTestId('brand-voidRequestExpiryMinutes').fill('240');
    await page.getByTestId('brand-actions').getByRole('button', { name: 'Save' }).click();
    await expect.poll(async () => (await shop.owner.json<{ voidApprovalMode: number; voidRequestExpiryMinutes: number }>('GET', 'settings/brand'))).toMatchObject({
      voidApprovalMode: VOID_APPROVAL.refundsAndCancels,
      voidRequestExpiryMinutes: 240,
    });
    await page.screenshot({ path: `${SHOTS}/a2-shop-setting-1440.png`, fullPage: true });

    const order = await shop.completedOrder(cashier.session);
    const refused = await shop.voidWith(cashier.session, order.id, {});
    expect(refused.status()).toBe(403);
  });

  test('a bell row for a request in another branch switches the approver to that branch and opens the list', async ({ request, platform, newContext }) => {
    const shop = await ApprovalShop.open(request, platform);
    const branch = await shop.owner.json<{ id: string }>('POST', 'branches', { name: 'Makati Ayala', code: branchCode(), address: '12 Rizal Avenue, Manila', phone: null });
    const cashier = await shop.cashier('Joy');
    const manager = await shop.manager('Marco');
    const access = await shop.owner.call('PUT', `users/${cashier.id}/branch-access`, { isAllBranches: false, branchIds: [branch.id], defaultBranchId: branch.id });
    expect(access.ok(), await access.text()).toBeTruthy();
    const drink = await shop.product(130);
    const order = await shop.place(cashier.session, drink.id, inBranch(branch.id));
    const created = await shop.owner.call('GET', 'branches');
    expect(created.ok()).toBeTruthy();
    const mainBranch = (await created.json() as { id: string; isMain: boolean }[]).find((b) => b.isMain)!;

    const response = await cashier.session.call('POST', `orders/${order.id}/void-requests`, {
      reasonId: await shop.reasonId(),
      note: 'Wrong size made',
      notReturnedLineIds: [],
    });
    expect(response.ok(), await response.text()).toBeTruthy();

    const page = await pageFor(newContext, manager, VIEWPORTS[2], mainBranch.id);
    await page.goto('/orders/editor');
    const bell = new NotificationBell(page);
    await bell.open();
    await bell.panel.locator('[data-bell-item]').filter({ hasText: 'Refund needs approval' }).first().click();

    await expect(page).toHaveURL(/\/orders\/attention\/void-requests/);
    await expect.poll(() => page.evaluate((key) => localStorage.getItem(key), BRANCH_KEY)).toBe(branch.id);
    await expect(new VoidRequestsPage(page).row(order.orderNumber)).toBeVisible();
  });

  test('the list sorts by amount and filters by who asked and by status', async ({ request, platform, newContext }) => {
    const shop = await ApprovalShop.open(request, platform);
    const joy = await shop.cashier('Joy');
    const ben = await shop.cashier('Ben');
    const manager = await shop.manager('Marco');
    const cheap = await shop.completedOrder(joy.session, 80);
    const mid = await shop.completedOrder(ben.session, 140);
    const dear = await shop.completedOrder(joy.session, 260);
    await shop.ask(joy.session, cheap.id);
    await shop.ask(ben.session, mid.id);
    const askedDear = await shop.ask(joy.session, dear.id);
    await manager.session.json<unknown>('POST', `orders/void-requests/${askedDear.id}/reject`, { decisionNote: 'Not today' });
    const page = await pageFor(newContext, manager, VIEWPORTS[2]);
    const list = new VoidRequestsPage(page);

    await list.open();
    await expect(list.row(cheap.orderNumber)).toBeVisible();
    await expect(list.row(mid.orderNumber)).toBeVisible();
    await expect(list.row(dear.orderNumber)).toHaveCount(0);

    await list.columns.getByRole('button', { name: /Amount/ }).click();
    const order = async (): Promise<number[]> =>
      (await page.locator('[data-testid^="void-request-"]').evaluateAll((rows) => rows.map((row) => Number((row as HTMLElement).dataset.testid!.replace('void-request-', ''))))).filter((n) => !Number.isNaN(n));
    const first = await order();
    await list.columns.getByRole('button', { name: /Amount/ }).click();
    const expected = [...first].reverse();
    await expect.poll(order).toEqual(expected);

    await list.openFilters();
    await page.getByRole('radio', { name: /Joy/ }).check();
    await page.screenshot({ path: `${SHOTS}/a2-void-filters-1440.png` });
    await expect(page.locator('[data-testid^="void-request-"]')).toHaveCount(1);

    await page.locator('input[name="void-status"][data-status="2"]').check();
    await expect(list.row(dear.orderNumber)).toBeVisible();
  });
});
