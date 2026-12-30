import { mkdirSync } from 'node:fs';
import { Api } from '@api/index';
import { expect, test } from '@fixtures/index';
import { Role } from '@data/users';
import { measureOverflow, overflowProblem, VIEWPORTS } from '@utils/layout';
import { NotificationBell } from '@pages/notification-bell.page';
import { unique } from '@utils/unique';

const SHOTS = process.env.E2E_VISUAL_SHOTS_DIR ?? 'test-results/alerts';
const ALERTS = '/alerts';

interface AlertGroup {
  readonly key: string;
  readonly canMute: boolean;
  readonly muted: boolean;
}

interface BrandBody {
  readonly [key: string]: unknown;
}

async function groupsOf(api: Api, role: Role): Promise<AlertGroup[]> {
  return api.client.json<AlertGroup[]>(role, 'GET', 'notifications/alerts');
}

async function setMuted(api: Api, role: Role, key: string, muted: boolean): Promise<void> {
  const response = await api.client.call(role, 'PUT', `notifications/alerts/${key}`, { body: { muted } });
  expect(response.ok()).toBeTruthy();
}

test.describe('alerts @notifications @alerts', () => {
  const expectedGroups: ReadonlyArray<readonly [Role, string[]]> = [
    ['owner', ['orders', 'chat', 'kitchen', 'stock', 'transfers', 'subscription', 'held-orders', 'security', 'approvals']],
    ['admin', ['orders', 'chat', 'kitchen', 'stock', 'transfers', 'subscription', 'held-orders', 'security', 'approvals']],
    ['cashier', ['orders', 'chat', 'kitchen', 'approvals']],
    ['kitchen', ['kitchen']],
    ['stockmgr', ['stock', 'transfers']],
    ['viewer', ['stock', 'transfers']],
    ['itemmgr', []],
  ];

  for (const [role, keys] of expectedGroups) {
    test(`${role} is offered only the alert groups their permissions can send`, async ({ api }) => {
      expect((await groupsOf(api, role)).map((g) => g.key)).toEqual(keys);
    });
  }

  test('a person can mute a group, only for themselves, and billing, held orders and security cannot be muted', async ({ api }) => {
    try {
      await setMuted(api, 'cashier', 'chat', true);
      expect((await groupsOf(api, 'cashier')).find((g) => g.key === 'chat')?.muted).toBe(true);
      expect((await groupsOf(api, 'admin')).find((g) => g.key === 'chat')?.muted).toBe(false);

      const refused = await api.client.call('owner', 'PUT', 'notifications/alerts/subscription', { body: { muted: true } });
      expect(refused.status()).toBe(400);
      const wrongRole = await api.client.call('kitchen', 'PUT', 'notifications/alerts/stock', { body: { muted: true } });
      expect(wrongRole.status()).toBe(400);
    } finally {
      await setMuted(api, 'cashier', 'chat', false);
    }
  });

  test('the Alerts page works at phone, tablet and desktop width: switches, saved mute, device status', async ({ api, signIn }) => {
    mkdirSync(SHOTS, { recursive: true });
    const page = await signIn('cashier');
    try {
      for (const viewport of VIEWPORTS) {
        await test.step(viewport.name, async () => {
          await page.setViewportSize({ width: viewport.width, height: viewport.height });
          await page.goto(ALERTS);

          await expect(page.getByRole('heading', { name: 'Alerts', exact: true })).toBeVisible();
          await expect(page.getByTestId('alerts-list').getByRole('listitem')).toHaveCount(4);
          await expect(page.getByTestId('alert-toggle-orders')).toBeChecked();
          await expect(page.getByTestId('alert-toggle-stock')).toHaveCount(0);
          await expect(page.getByTestId('device-alerts-status')).toBeVisible();
          expect(overflowProblem(await measureOverflow(page))).toBeNull();

          await page.getByTestId('alert-toggle-orders').click();
          await expect(page.getByTestId('alert-toggle-orders')).not.toBeChecked();
          await expect.poll(async () => (await groupsOf(api, 'cashier')).find((g) => g.key === 'orders')?.muted).toBe(true);
          await page.waitForTimeout(300);
          await page.screenshot({ path: `${SHOTS}/alerts-cashier-${viewport.width}.png` });

          await page.reload();
          await expect(page.getByTestId('alert-toggle-orders')).not.toBeChecked();
          await page.getByTestId('alert-toggle-orders').click();
          await expect(page.getByTestId('alert-toggle-orders')).toBeChecked();
          await expect.poll(async () => (await groupsOf(api, 'cashier')).find((g) => g.key === 'orders')?.muted).toBe(false);
        });
      }
    } finally {
      await setMuted(api, 'cashier', 'orders', false);
    }
  });

  test('an owner sees billing, held orders and security as always on, with no switch', async ({ signIn }) => {
    mkdirSync(SHOTS, { recursive: true });
    const page = await signIn('owner');
    for (const viewport of VIEWPORTS) {
      await page.setViewportSize({ width: viewport.width, height: viewport.height });
      await page.goto(ALERTS);
      await expect(page.getByTestId('alerts-list').getByRole('listitem')).toHaveCount(9);
      await expect(page.getByTestId('alert-group-subscription').getByTestId('alert-always-on')).toBeVisible();
      await expect(page.getByTestId('alert-group-held-orders').getByTestId('alert-always-on')).toBeVisible();
      await expect(page.getByTestId('alert-group-security').getByTestId('alert-always-on')).toBeVisible();
      await expect(page.getByTestId('alert-group-approvals').getByTestId('alert-always-on')).toBeVisible();
      await expect(page.getByTestId('alert-toggle-subscription')).toHaveCount(0);
      expect(overflowProblem(await measureOverflow(page))).toBeNull();
      await page.screenshot({ path: `${SHOTS}/alerts-owner-${viewport.width}.png`, fullPage: true });
    }
  });

  test('the profile menu and the Notifications page both lead to the Alerts page', async ({ signIn }) => {
    const page = await signIn('cashier');
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/notifications');
    mkdirSync(SHOTS, { recursive: true });
    for (const viewport of VIEWPORTS) {
      await page.setViewportSize({ width: viewport.width, height: viewport.height });
      await page.screenshot({ path: `${SHOTS}/notifications-header-${viewport.width}.png`, clip: { x: 0, y: 0, width: viewport.width, height: 180 } });
    }
    await page.setViewportSize({ width: 1440, height: 900 });
    const link = page.getByTestId('notifications-alerts-link');
    const neighbour = page.getByTestId('mark-all-read');
    for (const property of ['borderTopWidth', 'height', 'borderRadius', 'transitionDuration'] as const) {
      expect(await link.evaluate((el, p) => getComputedStyle(el)[p], property)).toBe(await neighbour.evaluate((el, p) => getComputedStyle(el)[p], property));
    }
    await link.click();
    await expect(page).toHaveURL(/\/alerts$/);
    await page.getByTestId('alerts-back').click();
    await expect(page).toHaveURL(/\/notifications$/);

    await page.locator('[data-testid="sidebar-avatar"]').first().click();
    await page.locator('[data-testid="menu-alerts"]:visible').click();
    await expect(page).toHaveURL(/\/alerts$/);
  });

  test('the kitchen board tells a cook whether this device will ring, at every width', async ({ signIn }) => {
    mkdirSync(SHOTS, { recursive: true });
    const page = await signIn('kitchen');
    for (const viewport of VIEWPORTS) {
      await page.setViewportSize({ width: viewport.width, height: viewport.height });
      await page.goto('/kitchen');
      const status = page.getByTestId('device-alerts-status');
      await expect(status).toBeVisible();
      await expect(status).toHaveAttribute('data-state', /^(on|off|blocked|unsupported)$/);
      expect(overflowProblem(await measureOverflow(page))).toBeNull();
      await page.screenshot({ path: `${SHOTS}/kitchen-status-${viewport.width}.png` });
    }
  });

  test('a device that allows notifications and holds a token reads "Alerts on"', async ({ newContext }) => {
    const context = await newContext();
    await context.addInitScript(() => {
      Object.defineProperty(Notification, 'permission', { get: () => 'granted' });
      Notification.requestPermission = () => Promise.resolve('granted');
    });
    const page = await context.newPage();
    const { LoginPage } = await import('@pages/login.page');
    const { testPassword } = await import('@data/env');
    const login = new LoginPage(page);
    await login.open();
    await login.signIn('kitchen', testPassword());
    await page.waitForURL((url) => !url.pathname.includes('login'));
    await page.evaluate(() => localStorage.setItem('pushToken', 'e2e-device-token'));
    await page.goto('/kitchen');

    await expect(page.getByTestId('device-alerts-status')).toHaveAttribute('data-state', 'on');
    await expect(page.getByTestId('device-alerts-status')).toContainText('Alerts on');
    await expect(page.getByTestId('device-alerts-turn-on')).toHaveCount(0);
  });

  test('the shop switches for kitchen alerts show under the kitchen board switch and keep what the owner chose', async ({ api, signIn }) => {
    const brand = await api.client.json<BrandBody>('owner', 'GET', 'settings/brand');
    const page = await signIn('owner');
    try {
      await api.client.json('owner', 'PUT', 'settings/brand', { ...brand, kitchenBoardEnabled: true, kitchenAlertsEnabled: true, kitchenPushChanges: true });
      for (const viewport of VIEWPORTS) {
        await page.setViewportSize({ width: viewport.width, height: viewport.height });
        await page.goto('/management/shop/branding');
        await expect(page.getByTestId('brand-kitchenAlertsEnabled')).toBeChecked();
        await expect(page.getByTestId('brand-kitchenPushChanges')).toBeChecked();
        expect(overflowProblem(await measureOverflow(page))).toBeNull();
      }

      await page.getByTestId('brand-kitchenAlertsEnabled').uncheck();
      await expect(page.getByTestId('brand-kitchenPushChanges')).toHaveCount(0);
    } finally {
      await api.client.json('owner', 'PUT', 'settings/brand', brand);
    }
  });

  test('tapping a bell item opens the page it is about', async ({ api, signIn }) => {
    const name = unique('E2E Bell Item');
    await api.items.create({ name, startingQuantity: 1, warningQuantity: 10, criticalQuantity: 2 });
    const page = await signIn('admin');
    await page.goto('/dashboard');
    const bell = new NotificationBell(page);
    await bell.open();
    const item = bell.panel.locator('[data-bell-item]').filter({ hasText: name }).first();
    await expect(item).toBeVisible();
    await item.click();
    await expect(page).toHaveURL(/\/inventory\//);
  });
});
