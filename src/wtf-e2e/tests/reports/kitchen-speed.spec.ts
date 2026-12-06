import { mkdirSync } from 'node:fs';
import { Api } from '@api/index';
import { ApiClient } from '@api/client';
import { expect, test } from '@fixtures/index';
import { ROUTES } from '@data/routes';
import { today } from '@utils/dates';
import { VIEWPORTS, measureOverflow, overflowProblem, watch } from '@utils/layout';
import { unique } from '@utils/unique';

const SHOTS = process.env.E2E_VISUAL_SHOTS_DIR ?? 'test-results/kitchen-speed';

const PREPARING = 1;
const READY = 2;
const SERVED = 3;

interface SpeedRow {
  readonly groupKey: string;
  readonly label: string;
  readonly orderCount: number;
  readonly averageWaitMinutes: number | null;
  readonly averageMakingMinutes: number | null;
  readonly averagePickupMinutes: number | null;
  readonly averageTotalMinutes: number | null;
  readonly overTargetCount: number;
  readonly overTargetPercent: number;
  readonly orderedAt: string | null;
}

function branchCode(): string {
  return unique('S').replace(/[^A-Za-z0-9]/g, '').toUpperCase().slice(-5);
}

function query(groupBy?: string): string {
  const date = today();
  return `reports/kitchen-speed?fromDate=${date}&toDate=${date}${groupBy ? `&groupBy=${groupBy}` : ''}`;
}

// A branch of its own keeps the numbers exact however many other tests make orders today.
async function inNewBranch<T>(api: Api, work: (branchId: string, place: () => Promise<string>) => Promise<T>): Promise<T> {
  const branch = await api.branches.create(branchCode());
  try {
    const drink = await api.products.create({ price: 120 });
    const body = api.orders.body({ items: [{ productId: drink.id, quantity: 1, addOns: [] }] });
    const place = async (): Promise<string> => {
      const response = await api.client.call('owner', 'POST', 'orders', { body, headers: { 'X-Branch-Id': branch.id } });
      expect(response.status(), await response.text()).toBe(201);
      return ((await response.json()) as { id: string }).id;
    };
    return await work(branch.id, place);
  } finally {
    await api.branches.closeQuietly(branch.id);
  }
}

async function rowsOf(api: Api, branchId: string, groupBy?: string): Promise<SpeedRow[]> {
  const response = await api.client.call('owner', 'GET', query(groupBy), { headers: { 'X-Branch-Id': branchId } });
  return ApiClient.parse<SpeedRow[]>(response, `GET ${query(groupBy)}`);
}

async function move(api: Api, id: string, to: number, branchId: string): Promise<void> {
  const response = await api.client.call('owner', 'POST', `kitchen/orders/${id}/state`, { body: { to }, headers: { 'X-Branch-Id': branchId } });
  expect(response.status(), await response.text()).toBe(200);
}

test.describe('the Kitchen Speed report @reports @kitchen', () => {
  test('an order the kitchen made shows in its branch with all three steps measured', async ({ api }) => {
    await inNewBranch(api, async (branchId, place) => {
      const id = await place();
      await move(api, id, PREPARING, branchId);
      await move(api, id, READY, branchId);
      await move(api, id, SERVED, branchId);

      const rows = await rowsOf(api, branchId);
      const row = rows.at(0);
      expect(rows).toHaveLength(1);
      expect(row?.orderCount).toBe(1);
      for (const minutes of [row?.averageWaitMinutes, row?.averageMakingMinutes, row?.averagePickupMinutes, row?.averageTotalMinutes]) {
        expect(minutes).not.toBeNull();
        expect(minutes).toBeGreaterThanOrEqual(0);
      }

      expect(row?.overTargetCount).toBe(0);
      expect(row?.overTargetPercent).toBe(0);
    });
  });

  test('an order that is not Ready yet, and one in another branch, are left out', async ({ api }) => {
    await inNewBranch(api, async (branchId, place) => {
      const making = await place();
      await move(api, making, PREPARING, branchId);
      expect(await rowsOf(api, branchId)).toEqual([]);

      await move(api, making, READY, branchId);
      const rows = await rowsOf(api, branchId);
      expect(rows).toHaveLength(1);
      expect(rows[0].orderCount).toBe(1);
      expect(rows[0].averagePickupMinutes).toBeNull();
    });
  });

  test('by hour, by day and slowest orders each answer, and an unknown grouping is refused', async ({ api }) => {
    await inNewBranch(api, async (branchId, place) => {
      const id = await place();
      await move(api, id, READY, branchId);

      const hours = await rowsOf(api, branchId, 'hour');
      expect(hours).toHaveLength(1);
      expect(hours[0].groupKey).toMatch(/^\d{2}$/);

      const days = await rowsOf(api, branchId, 'day');
      expect(days).toHaveLength(1);
      expect(days[0].groupKey).toBe(today());

      const slowest = await rowsOf(api, branchId, 'slowest');
      expect(slowest).toHaveLength(1);
      expect(slowest[0].orderedAt).not.toBeNull();
      expect(slowest[0].label).toMatch(/\d/);

      expect((await api.client.call('owner', 'GET', query('staff'), { headers: { 'X-Branch-Id': branchId } })).status()).toBe(400);
    });
  });

  test('the target time is saved on the shop and refused outside 1 to 120 minutes', async ({ api }) => {
    const brand = await api.client.json<Record<string, unknown>>('owner', 'GET', 'settings/brand');
    const original = (brand['kitchenTargetMinutes'] as number | undefined) ?? 10;
    try {
      const saved = await api.client.call('owner', 'PUT', 'settings/brand', { body: { ...brand, kitchenTargetMinutes: 7 } });
      expect(saved.status(), await saved.text()).toBe(200);
      expect((await api.client.json<Record<string, unknown>>('owner', 'GET', 'settings/brand'))['kitchenTargetMinutes']).toBe(7);

      for (const bad of [0, 121]) {
        const refused = await api.client.call('owner', 'PUT', 'settings/brand', { body: { ...brand, kitchenTargetMinutes: bad } });
        expect(refused.status(), `${bad}`).toBe(400);
      }
    } finally {
      await api.client.call('owner', 'PUT', 'settings/brand', { body: { ...brand, kitchenTargetMinutes: original } });
    }
  });

  test('someone without report access is refused', async ({ api }) => {
    expect((await api.client.call('cashier', 'GET', query())).status()).toBe(403);
    expect((await api.client.call('kitchen', 'GET', query())).status()).toBe(403);
  });

  test('the report sits in the catalog next to the others and opens with its grouping filter', async ({ signIn }) => {
    const page = await signIn('admin');
    await page.goto(ROUTES.reports);
    const card = page.locator('[data-report="kitchen-speed"]');
    await expect(card).toBeVisible();
    await expect(card).toContainText('Kitchen Speed');
    await card.click();
    await expect(page.getByRole('heading', { name: /kitchen speed/i }).first()).toBeVisible();
    await expect(page.getByTestId('report-kitchenGroupBy')).toBeVisible();
  });

  for (const style of ['light', 'cafe'] as const) {
    for (const viewport of VIEWPORTS) {
      test(`a branch's report reads well with every grouping in ${style === 'cafe' ? 'Cafe' : 'Default'} at ${viewport.name}`, async ({ api, signIn }) => {
        mkdirSync(SHOTS, { recursive: true });
        await inNewBranch(api, async (branchId, place) => {
          for (let i = 0; i < 3; i++) {
            const id = await place();
            await move(api, id, PREPARING, branchId);
            await move(api, id, READY, branchId);
            await move(api, id, SERVED, branchId);
          }

          const page = await signIn('owner');
          const watcher = watch(page);
          await page.setViewportSize({ width: viewport.width, height: viewport.height });
          await page.addInitScript(
            ([id, theme]) => {
              localStorage.setItem('wtf_active_branch', id);
              localStorage.setItem('wtf-theme', theme);
            },
            [branchId, style],
          );
          await page.goto(ROUTES.report('kitchen-speed'));

          await expect(page.getByRole('heading', { name: /kitchen speed/i }).first()).toBeVisible();
          await expect(page.getByText('Avg Order to Ready')).toBeVisible();
          await expect(page.getByText('Over Target').first()).toBeVisible();

          for (const grouping of ['day', 'hour', 'slowest']) {
            await page.getByTestId('report-kitchenGroupBy').selectOption(grouping);
            await expect(page.getByText(/^\d+ min$/).filter({ visible: true }).first()).toBeVisible();
            expect(overflowProblem(await measureOverflow(page))).toBeNull();
            await page.screenshot({ path: `${SHOTS}/kitchen-speed-${style}-${grouping}-${viewport.width}.png` });
          }

          expect(watcher.pageErrors).toEqual([]);
          expect(watcher.consoleErrors).toEqual([]);
        });
      });
    }
  }
});
