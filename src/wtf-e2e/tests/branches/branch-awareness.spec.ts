import { mkdirSync } from 'node:fs';
import { APIResponse, expect as baseExpect } from '@playwright/test';
import { World, closeWorld, inBranch, openWorld } from '@api/branch-scope';
import { ApiClient } from '@api/client';
import { ROUTES } from '@data/routes';
import { expect, test } from '@fixtures/index';
import { VIEWPORTS, measureOverflow, overflowProblem, watch } from '@utils/layout';
import { go } from '@utils/navigation';
import { unique } from '@utils/unique';

const SHOTS = process.env.E2E_VISUAL_SHOTS_DIR ?? 'test-results/branch-awareness';

interface StockedRow {
  readonly branchId: string;
  readonly isStocked: boolean;
}

test.describe('stocked-at, branch on transfers and link switching @branches @branchaware', () => {
  let world: World | undefined;
  let itemId = '';
  let itemName = '';

  test.beforeEach(async ({ api }) => {
    world = await openWorld(api);
    itemName = unique('Oat Milk');
    const created = await api.client.call('owner', 'POST', 'items', {
      headers: inBranch(world.branchA.id),
      body: { name: itemName, unitName: 'liter', sku: null, startingQuantity: 0, costPrice: 80, allowNegativeStock: true },
    });
    itemId = (await ApiClient.parse<{ id: string }>(created, 'create item')).id;
  });

  test.afterEach(async () => {
    await closeWorld(world);
  });

  async function putStockedAt(api: { client: ApiClient }, branchIds: string[]): Promise<APIResponse> {
    return api.client.call('owner', 'PUT', `items/${itemId}/stocked-at`, { body: { branchIds } });
  }

  test('unticking a branch hides the item there, keeps it elsewhere, and the last branch cannot be unticked', async ({ api }) => {
    const shop = world!;
    const keepB = await putStockedAt(api, [shop.branchB.id, shop.branchC.id]);
    expect(keepB.ok(), await keepB.text()).toBeTruthy();
    const rows = (await keepB.json()) as StockedRow[];
    expect(rows.find((r) => r.branchId === shop.branchA.id)?.isStocked).toBe(false);
    expect(rows.find((r) => r.branchId === shop.branchB.id)?.isStocked).toBe(true);

    const namesAt = async (branchId: string, extra = ''): Promise<string[]> => {
      const list = await api.client.call('owner', 'GET', `items${extra}`, { headers: inBranch(branchId) });
      return ((await list.json()) as { name: string }[]).map((i) => i.name);
    };
    expect(await namesAt(shop.branchA.id)).not.toContain(itemName);
    expect(await namesAt(shop.branchB.id)).toContain(itemName);
    expect(await namesAt(shop.branchA.id, '?includeNotStocked=true')).toContain(itemName);

    const none = await putStockedAt(api, []);
    expect(none.ok()).toBe(false);
    const again = (await (await api.client.call('owner', 'GET', `items/${itemId}/branch-settings`)).json()) as StockedRow[];
    expect(again.filter((r) => r.isStocked).length).toBeGreaterThan(0);
  });

  test('a branch that holds stock cannot be unticked until it is moved', async ({ api }) => {
    const shop = world!;
    const stocked = await api.client.call('owner', 'POST', `items/${itemId}/stock`, {
      headers: inBranch(shop.branchB.id),
      body: { itemId, quantity: 6, notes: 'delivery' },
    });
    expect(stocked.ok(), await stocked.text()).toBeTruthy();
    const refused = await putStockedAt(api, [shop.branchA.id, shop.branchC.id]);
    expect(refused.ok()).toBe(false);
    expect(await refused.text()).toContain(shop.branchB.code);
  });

  test('a transfer is found by id from either side, and a branch the person may not use answers like a missing record', async ({ api }) => {
    const shop = world!;
    await api.client.call('owner', 'POST', `items/${itemId}/stock`, { headers: inBranch(shop.branchA.id), body: { itemId, quantity: 10, notes: 'delivery' } });
    const sent = await api.client.call('owner', 'POST', 'stock-transfers', {
      headers: inBranch(shop.branchA.id),
      body: { toBranchId: shop.branchC.id, notes: 'Oat milk for the weekend', lines: [{ itemId, quantity: 4 }] },
    });
    const transfer = await ApiClient.parse<{ summary: { id: string } }>(sent, 'transfer').then((t) => t.summary);

    for (const branch of [shop.branchA, shop.branchC]) {
      const found = await api.client.call('owner', 'GET', `stock-transfers/${transfer.id}`, { headers: inBranch(branch.id) });
      expect(found.status(), `from ${branch.code}`).toBe(200);
    }

    const outsider = await shop.scope.callAs(shop.cashierB, 'GET', `stock-transfers/${transfer.id}`);
    const missing = await shop.scope.callAs(shop.cashierB, 'GET', `stock-transfers/${crypto.randomUUID()}`);
    expect(outsider.status()).toBe(missing.status());
    expect(await outsider.text()).toBe(await missing.text());

    const receiver = await api.client.call('owner', 'GET', 'notifications', { headers: inBranch(shop.branchC.id) });
    expect(receiver.ok()).toBeTruthy();
  });

  for (const viewport of VIEWPORTS) {
    test(`the Stocked At card and the transfers filters fit at ${viewport.name}`, async ({ signIn }) => {
      const shop = world!;
      mkdirSync(SHOTS, { recursive: true });
      const page = await signIn('owner');
      await page.setViewportSize({ width: viewport.width, height: viewport.height });
      const watcher = watch(page);

      await go(page, ROUTES.itemEdit(itemId));
      const card = page.getByTestId('stocked-at-card');
      await card.scrollIntoViewIfNeeded();
      await expect(card).toBeVisible();
      await page.getByTestId('stocked-at-some').check();
      await expect(page.getByTestId(`stocked-at-check-${shop.branchA.code}`)).toBeChecked();
      await page.getByTestId(`stocked-at-check-${shop.branchB.code}`).uncheck();
      await card.scrollIntoViewIfNeeded();
      expect.soft(overflowProblem(await measureOverflow(page)), `${viewport.name}: item editor overflow`).toBeNull();
      await page.screenshot({ path: `${SHOTS}/item-editor-${viewport.width}.png` });

      await page.locator('button[type="submit"][form="inventoryForm"]:visible').first().click();
      await expect(page).toHaveURL(new RegExp(`/inventory/items/details/${itemId}`));

      await go(page, ROUTES.itemDetails(itemId));
      await expect(page.getByText(itemName).first()).toBeVisible();
      await expect(page.getByTestId('branch-stocks')).toBeVisible();
      expect.soft(overflowProblem(await measureOverflow(page)), `${viewport.name}: item details overflow`).toBeNull();
      await page.screenshot({ path: `${SHOTS}/item-details-${viewport.width}.png` });

      await go(page, '/inventory/transfers');
      await expect(page.getByTestId('open-transfer').or(page.getByTestId('transfer-pick-branch')).first()).toBeVisible();
      expect.soft(overflowProblem(await measureOverflow(page)), `${viewport.name}: transfers overflow`).toBeNull();
      await page.screenshot({ path: `${SHOTS}/transfers-${viewport.width}.png` });

      baseExpect.soft(watcher.pageErrors, `${viewport.name}: page errors`).toEqual([]);
    });
  }
});
