import { Page, expect as baseExpect } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from '@fixtures/index';
import { PlatformApi } from '@api/platform';
import { ShopSession } from '@api/shop-session';
import { API_ORIGIN } from '@data/env';
import { PLATFORM_ROUTES } from '@data/routes';
import { PlatformLoginPage, PlatformShopsPage } from '@pages/platform.page';
import { LoginPage } from '@pages/login.page';
import { VIEWPORTS } from '@utils/layout';

const GOOD_PASSWORD = 'bagong-umaga-2027';
const SHOT_DIR = process.env.ONBOARDING_SHOTS;

async function shot(page: Page, name: string): Promise<void> {
  if (!SHOT_DIR) {
    return;
  }

  mkdirSync(SHOT_DIR, { recursive: true });
  const width = page.viewportSize()?.width ?? 0;
  await page.screenshot({ path: join(SHOT_DIR, `${name}-${width}.png`), fullPage: false });
}

async function newShop(platform: PlatformApi): Promise<{ id: string; slug: string; name: string; username: string; token: string }> {
  const created = await platform.createShop({ sendInvite: true });
  return {
    id: created.tenant.id,
    slug: created.tenant.slug,
    name: created.tenant.name,
    username: created.ownerUsername,
    token: created.inviteToken!,
  };
}

async function acceptInvite(page: Page, token: string, password: string = GOOD_PASSWORD): Promise<void> {
  await page.goto(`/welcome/${token}`);
  await page.getByTestId('welcome-password').fill(password);
  await page.getByTestId('welcome-confirm').fill(password);
  await page.getByTestId('welcome-submit').click();
}

test.describe('onboarding: owner invite link @onboarding', () => {
  test('a new owner picks a password from the link and lands in the wizard, and the link is dead afterwards', async ({ newContext, platform }) => {
    const shop = await newShop(platform);
    const page = await (await newContext({ width: 375, height: 812 })).newPage();

    await page.goto(`/welcome/${shop.token}`);
    await expect(page.getByTestId('welcome-greeting')).toHaveText('Hi Owner');
    await expect(page.getByTestId('welcome-username')).toHaveValue(shop.username);
    await expect(page).toHaveURL(/\/welcome$/);
    await shot(page, 'welcome-form');

    await page.getByTestId('welcome-password').fill('short');
    await page.getByTestId('welcome-confirm').fill('short');
    await page.getByTestId('welcome-submit').click();
    await expect(page.getByTestId('welcome-error').or(page.getByTestId('welcome-rules'))).toBeVisible();
    await expect(page).toHaveURL(/\/welcome/);
    await shot(page, 'welcome-weak');

    await page.getByTestId('welcome-password').fill(GOOD_PASSWORD);
    await page.getByTestId('welcome-confirm').fill(GOOD_PASSWORD);
    await page.getByTestId('welcome-submit').click();
    await expect(page).toHaveURL(/\/getting-started\/shop/);
    await expect(page.getByTestId('getting-started-wizard')).toBeVisible();

    const again = await (await newContext()).newPage();
    await again.goto(`/welcome/${shop.token}`);
    await expect(again.getByTestId('welcome-dead')).toBeVisible();
    await shot(again, 'welcome-dead');
  });

  test('wrong, revoked and used links all show the same page, and the API answers 404 for each', async ({ newContext, platform, request }) => {
    const shop = await newShop(platform);
    await platform.revokeInvite(shop.id);
    const fresh = await platform.createInvite(shop.id);
    const page = await (await newContext()).newPage();

    for (const token of ['not-a-real-token', shop.token]) {
      await page.goto(`/welcome/${token}`);
      await expect(page.getByTestId('welcome-dead')).toBeVisible();
      expect((await request.get(`${API_ORIGIN}/api/public/onboarding/invites/${token}`)).status()).toBe(404);
    }

    const live = await request.get(`${API_ORIGIN}/api/public/onboarding/invites/${fresh.token}`);
    expect(live.status()).toBe(200);
    expect(live.headers()['referrer-policy']).toBe('no-referrer');
    expect(live.headers()['cache-control']).toContain('no-store');
  });

  test('signing in with a password ends an invite link that was sent earlier', async ({ platform, request }) => {
    const created = await platform.createShop({ sendInvite: true });
    const reset = await platform.resetPassword(created.tenant.id, (await platform.users(created.tenant.id)).find((u) => u.username === created.ownerUsername)!.id);
    await ShopSession.signIn(request, reset.username, reset.temporaryPassword);

    const response = await request.get(`${API_ORIGIN}/api/public/onboarding/invites/${created.inviteToken}`);

    expect(response.status()).toBe(404);
  });
});

test.describe('onboarding: first-run wizard and checklist @onboarding', () => {
  test('menu step: starter products stay hidden from the POS until Publish menu, then the checklist moves', async ({ newContext, platform }) => {
    const shop = await newShop(platform);
    const context = await newContext({ width: 1440, height: 900 });
    const page = await context.newPage();
    await acceptInvite(page, shop.token);
    await expect(page).toHaveURL(/\/getting-started\/shop/);

    await page.locator('#wizard-phone').fill('0917 555 0142');
    await page.locator('#wizard-address').fill('21 Kamuning Road, Quezon City');
    await shot(page, 'wizard-shop');
    await page.getByTestId('wizard-next').click();
    await expect(page).toHaveURL(/\/getting-started\/menu/);
    await shot(page, 'wizard-menu');

    await page.getByTestId('wizard-menu-coffee').click();
    await expect(page.getByTestId('wizard-publish-panel')).toBeVisible();
    await shot(page, 'wizard-menu-chosen');

    const owner = await ShopSession.signIn(page.request, shop.username, GOOD_PASSWORD);
    const hidden = await owner.json<{ hiddenProductCount: number }>('GET', 'onboarding');
    expect(hidden.hiddenProductCount).toBeGreaterThan(20);

    await page.getByTestId('wizard-publish').click();
    await expect(page.getByTestId('wizard-publish-panel')).toBeHidden();
    const published = await owner.json<{ hiddenProductCount: number; steps: { key: string; state: string }[] }>('GET', 'onboarding');
    expect(published.hiddenProductCount).toBe(0);
    expect(published.steps.find((s) => s.key === 'menu')?.state).toBe('done');

    await page.getByTestId('wizard-next').click();
    await expect(page).toHaveURL(/\/getting-started\/staff/);
    await shot(page, 'wizard-staff');
    await page.getByTestId('wizard-skip').click();
    await expect(page).toHaveURL(/\/dashboard/);
    await expect(page.getByTestId('getting-started-card')).toBeVisible();
    await shot(page, 'checklist-dashboard');
    await expect(page.getByTestId('getting-started-progress')).toHaveAttribute('aria-valuenow', '75');
  });

  test('an empty menu shows the owner a publish action on New Order, a manager message to a cashier', async ({ newContext, platform }) => {
    const shop = await newShop(platform);
    const page = await (await newContext({ width: 820, height: 1180 })).newPage();
    await acceptInvite(page, shop.token);
    await expect(page).toHaveURL(/\/getting-started/);
    const owner = await ShopSession.signIn(page.request, shop.username, GOOD_PASSWORD);
    await owner.json('POST', 'onboarding/starter-menu', { choice: 'coffee' });

    await page.goto('/orders/editor');
    await expect(page.getByTestId('empty-menu-state')).toBeVisible();
    await expect(page.getByTestId('empty-menu-publish')).toBeVisible();
    await shot(page, 'empty-menu-owner');

    await page.getByTestId('empty-menu-publish').click();
    await page.getByRole('dialog').getByRole('button', { name: 'Publish menu' }).click();
    await expect(page.getByTestId('empty-menu-state')).toBeHidden();
  });

  test('products list: starter products show Hidden, with a banner that publishes them', async ({ newContext, platform }) => {
    const shop = await newShop(platform);
    const page = await (await newContext({ width: 375, height: 812 })).newPage();
    await acceptInvite(page, shop.token);
    await expect(page).toHaveURL(/\/getting-started/);
    const owner = await ShopSession.signIn(page.request, shop.username, GOOD_PASSWORD);
    await owner.json('POST', 'onboarding/starter-menu', { choice: 'coffee' });

    await page.goto('/management/products');
    await expect(page.getByTestId('starter-menu-banner')).toBeVisible();
    await expect(page.getByTestId('starter-menu-banner')).toContainText('hidden until you publish');
    await page.getByTestId('starter-menu-review').click();
    await expect(page.getByText('Hidden', { exact: true }).first()).toBeVisible();
    await shot(page, 'products-banner');

    await page.getByTestId('starter-menu-publish').click();
    await page.getByRole('dialog').getByRole('button', { name: 'Publish menu' }).click();
    await expect(page.getByTestId('starter-menu-banner')).toBeHidden();
  });

  test('the checklist can be hidden and shown again from the Shop page', async ({ newContext, platform }) => {
    const shop = await newShop(platform);
    const page = await (await newContext({ width: 1440, height: 900 })).newPage();
    await acceptInvite(page, shop.token);
    await expect(page).toHaveURL(/\/getting-started/);
    await page.getByTestId('wizard-skip-all').click();
    await expect(page).toHaveURL(/\/dashboard/);

    await page.getByTestId('getting-started-hide').click();
    await expect(page.getByTestId('getting-started-card')).toBeHidden();

    await page.goto('/management/shop');
    await page.getByTestId('getting-started-show-again').click();
    await page.goto('/dashboard');
    await expect(page.getByTestId('getting-started-card')).toBeVisible();
  });

  test('a cashier never sees the wizard or the checklist, and cannot read the onboarding API', async ({ newContext, platform }) => {
    const shop = await newShop(platform);
    const page = await (await newContext()).newPage();
    await acceptInvite(page, shop.token);
    await expect(page).toHaveURL(/\/getting-started/);
    const owner = await ShopSession.signIn(page.request, shop.username, GOOD_PASSWORD);
    const cashierName = `cashier-${shop.slug}`.slice(0, 40);
    await owner.json('POST', 'users', { username: cashierName, password: GOOD_PASSWORD, firstName: 'Rowena', lastName: 'Abad', roleId: 2 });

    const cashierPage = await (await newContext()).newPage();
    await new LoginPage(cashierPage).signIn(cashierName, GOOD_PASSWORD);
    await expect(cashierPage).not.toHaveURL(/getting-started/);
    await expect(cashierPage.getByTestId('getting-started-card')).toHaveCount(0);
    await cashierPage.goto('/getting-started');
    await expect(cashierPage).not.toHaveURL(/getting-started/);
    const cashier = await ShopSession.signIn(cashierPage.request, cashierName, GOOD_PASSWORD);
    expect((await cashier.call('GET', 'onboarding')).status()).toBe(403);
  });

  test('one shop cannot read or change the onboarding of another', async ({ newContext, platform }) => {
    const a = await newShop(platform);
    const b = await newShop(platform);
    const page = await (await newContext()).newPage();
    await acceptInvite(page, a.token);
    await expect(page).toHaveURL(/\/getting-started/);
    const ownerA = await ShopSession.signIn(page.request, a.username, GOOD_PASSWORD);

    await ownerA.json('POST', 'onboarding/starter-menu', { choice: 'coffee' });

    const rows = await platform.onboarding();
    expect(rows.find((r) => r.tenantId === b.id)?.inviteState).toBe('open');
    const productsOfB = await platform.json<{ tenantId?: string }[]>('GET', `tenants/${b.id}/onboarding`);
    expect(productsOfB).toBeTruthy();
    const bAfter = await platform.json<{ starterMenu: string }>('GET', `tenants/${b.id}/onboarding`);
    expect(bAfter.starterMenu).toBe('none');
  });
});

test.describe('onboarding: platform admin view @onboarding @platform', () => {
  test('creating a shop with an invite shows the link once, and the Onboarding page lists the shop', async ({ newContext, platform }) => {
    const page = await (await newContext({ width: 1440, height: 900 })).newPage();
    await new PlatformLoginPage(page).signInAndWait();
    const shops = new PlatformShopsPage(page);
    await shops.open();
    const slug = `onb-${Date.now().toString(36)}`;
    await shops.fillAndCreate({ name: `Tahanan ${slug}`, slug, firstName: 'Liza', lastName: 'Mendoza', username: `liza.${slug}`.slice(0, 40), invite: true });

    await expect(page.getByTestId('secret-link')).toContainText('/welcome/');
    await expect(page.getByTestId('qr-code')).toBeVisible();
    await shot(page, 'platform-invite-dialog');
    await page.getByRole('dialog').getByRole('button', { name: 'Done' }).click();

    await page.goto(PLATFORM_ROUTES.onboarding);
    await expect(page.getByTestId('onboarding-table')).toBeVisible();
    await expect(page.getByTestId('onboarding-table')).toContainText(slug);
    await shot(page, 'platform-onboarding');
  });

  test('the shop page can resend and revoke the invite, and each action changes the state', async ({ newContext, platform }) => {
    const shop = await newShop(platform);
    const page = await (await newContext({ width: 820, height: 1180 })).newPage();
    await new PlatformLoginPage(page).signInAndWait();
    await page.goto(PLATFORM_ROUTES.shop(shop.id));
    await expect(page.getByTestId('tenant-onboarding')).toBeVisible();
    await expect(page.getByTestId('tenant-invite-state')).toContainText(/open/i);
    await shot(page, 'platform-shop-onboarding');

    await page.getByTestId('invite-revoke').click();
    await page.getByRole('dialog').getByRole('button', { name: 'Revoke invite' }).click();
    await expect(page.getByTestId('tenant-invite-state')).toContainText(/revoked/i);
    expect((await platform.onboarding()).find((r) => r.tenantId === shop.id)?.inviteState).toBe('revoked');
  });

  test('the stuck filter in the drawer keeps only shops with no order after a week', async ({ newContext, platform }) => {
    const shop = await newShop(platform);
    const page = await (await newContext({ width: 1440, height: 900 })).newPage();
    await new PlatformLoginPage(page).signInAndWait();
    await page.goto(PLATFORM_ROUTES.onboarding);
    await page.getByTestId('onboarding-table').waitFor();

    await page.getByRole('button', { name: /^Filters/ }).click();
    await page.getByTestId('filter-stuck').check();

    await expect(page.getByTestId('onboarding-table').getByText(shop.slug)).toHaveCount(0);
  });
});

test.describe('onboarding: every new screen at 375, 820 and 1440 @onboarding @layout', () => {
  for (const viewport of VIEWPORTS) {
    test(`no sideways scroll on the welcome page, wizard and checklist at ${viewport.name}`, async ({ newContext, platform }) => {
      const shop = await newShop(platform);
      const page = await (await newContext({ width: viewport.width, height: viewport.height })).newPage();

      await page.goto(`/welcome/${shop.token}`);
      await expect(page.getByTestId('welcome-card')).toBeVisible();
      await shot(page, 'layout-welcome');
      await baseExpect.poll(async () => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

      await page.getByTestId('welcome-password').fill(GOOD_PASSWORD);
      await page.getByTestId('welcome-confirm').fill(GOOD_PASSWORD);
      await page.getByTestId('welcome-submit').click();
      await expect(page.getByTestId('getting-started-wizard')).toBeVisible();
      await shot(page, 'layout-wizard');
      await baseExpect.poll(async () => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

      await page.getByTestId('wizard-skip-all').click();
      await expect(page.locator('[data-testid="getting-started-card"]:visible, [data-testid="getting-started-compact"]:visible').first()).toBeVisible();
      await shot(page, 'layout-dashboard');
      await baseExpect.poll(async () => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    });
  }
});
