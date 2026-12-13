import { Page } from '@playwright/test';
import { expect, test } from '@fixtures/index';
import { LoginPage } from '@pages/login.page';
import { VIEWPORTS, measureOverflow, overflowProblem } from '@utils/layout';
import { openShop, TestShop } from '@utils/tenants';

const LOOK = '/management/shop/look';
const TEAL = '#0f766e';

async function signedIn(page: Page, shop: TestShop): Promise<void> {
  await new LoginPage(page).signIn(shop.ownerUsername, shop.ownerPassword);
  await page.waitForURL((url) => !url.pathname.includes('login'));
}

async function openLoginKeepingBrand(page: Page): Promise<void> {
  // The login page shows the brand remembered from the last visit, so drop only the session and keep that memory.
  await page.waitForFunction((key) => localStorage.getItem(key) !== null, 'wtf-brand-cache');
  await page.evaluate(() => {
    for (const key of ['token', 'refreshToken']) {
      localStorage.removeItem(key);
    }
  });
  await page.goto('/login');
}

async function brandVariable(page: Page): Promise<string> {
  return page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--brand').trim().toLowerCase());
}

test.describe('shop colours and logo mark @branding @layout', () => {
  test('a Pro shop picks a colour, sees it in the preview, saves it and keeps it after a reload', async ({ newContext, request, platform }) => {
    const shop = await openShop(request, platform, { planCode: 'pro' });
    const page = await (await newContext({ width: 1440, height: 900 })).newPage();
    await signedIn(page, shop);
    await page.goto(LOOK);

    const save = page.getByTestId('look-save');
    await expect(page.getByTestId('look-currently')).toContainText(/no custom colour|default/i);
    await page.getByTestId('look-primaryColor').fill(TEAL);
    await expect(page.getByTestId('look-color-result')).toContainText('Looks good');
    await expect(page.getByTestId('look-changes')).toBeVisible();
    await expect
      .poll(() => page.getByTestId('look-preview-button').evaluate((el) => getComputedStyle(el).backgroundColor))
      .toBe('rgb(15, 118, 110)');
    await expect(save).toBeEnabled();
    await save.click();

    await expect.poll(async () => (await shop.owner.json<{ primaryColor: string | null }>('GET', 'settings/brand')).primaryColor).toBe(TEAL);
    await page.reload();
    await expect.poll(() => brandVariable(page)).toBe(TEAL);
  });

  test('a bad colour is flagged, a too-light one comes with a suggestion, and Save stays off', async ({ newContext, request, platform }) => {
    const shop = await openShop(request, platform, { planCode: 'pro' });
    const page = await (await newContext({ width: 1440, height: 900 })).newPage();
    await signedIn(page, shop);
    await page.goto(LOOK);

    const field = page.getByTestId('look-primaryColor');
    await field.fill('not-a-colour');
    await expect(page.getByTestId('look-color-result')).toContainText(/look like #/i);
    await expect(page.getByTestId('look-save')).toBeDisabled();

    await field.fill('#fff3b0');
    await expect(page.getByTestId('look-suggestion')).toBeVisible();
    await expect(page.getByTestId('look-save')).toBeDisabled();
    await page.getByTestId('look-suggestion').click();
    await expect(page.getByTestId('look-color-result')).toContainText('Looks good');
    await expect(page.getByTestId('look-save')).toBeEnabled();
  });

  test('"Try on the whole app" shows a bar, stays until stopped and saves nothing', async ({ newContext, request, platform }) => {
    const shop = await openShop(request, platform, { planCode: 'pro' });
    const page = await (await newContext({ width: 1440, height: 900 })).newPage();
    await signedIn(page, shop);
    await page.goto(LOOK);
    await page.getByTestId('look-primaryColor').fill('#7c2d12');
    await page.getByTestId('look-try-on').click();

    const bar = page.getByTestId('try-on-bar');
    await expect(bar).toBeVisible();
    await expect.poll(() => brandVariable(page)).toBe('#7c2d12');
    await bar.getByRole('button', { name: /stop previewing/i }).click();
    await expect(bar).toHaveCount(0);
    await expect.poll(() => brandVariable(page)).not.toBe('#7c2d12');
    expect((await shop.owner.json<{ primaryColor: string | null }>('GET', 'settings/brand')).primaryColor).toBeNull();
  });

  test('a Starter shop has no Brand look card and the API names the missing feature', async ({ newContext, request, platform }) => {
    const shop = await openShop(request, platform, { planCode: 'starter' });
    const page = await (await newContext({ width: 1440, height: 900 })).newPage();
    await signedIn(page, shop);
    await page.goto('/management/shop');
    await expect(page.getByTestId('shop-hub')).toBeVisible();
    await expect(page.getByTestId('shop-card-look')).toHaveCount(0);

    const response = await shop.owner.call('PUT', 'settings/brand/look', { primaryColor: TEAL, themeBase: 'light' });
    expect(response.status()).toBe(403);
    expect(await response.text()).toContain('branding');
  });

  test('only the Business plan removes "Powered by" and the API refuses a colour that is hard to read', async ({ newContext, request, platform }) => {
    const pro = await openShop(request, platform, { planCode: 'pro' });
    const business = await openShop(request, platform, { planCode: 'business' });

    const refused = await pro.owner.call('PUT', 'settings/brand/look', { primaryColor: '#fff3b0', themeBase: 'light' });
    expect(refused.status()).toBe(400);

    for (const [shop, shown] of [[pro, true], [business, false]] as const) {
      await shop.owner.json('PUT', 'settings/brand/look', { primaryColor: TEAL, themeBase: 'light', loginHeadline: 'Kape para sa buong barangay', footerText: 'Bukas araw-araw' });
      const page = await (await newContext({ width: 1440, height: 900 })).newPage();
      await signedIn(page, shop);
      await openLoginKeepingBrand(page);
      await expect(page.getByTestId('login-headline')).toContainText('Kape para sa buong barangay');
      await expect(page.getByTestId('login-footer')).toContainText('Bukas araw-araw');
      await expect(page.getByTestId('powered-by')).toHaveCount(shown ? 1 : 0);
    }
  });

  test('the platform area and the customer link failure page never wear a shop colour', async ({ newContext, request, platform }) => {
    const shop = await openShop(request, platform, { planCode: 'pro' });
    await shop.owner.json('PUT', 'settings/brand/look', { primaryColor: TEAL, themeBase: 'light' });
    const page = await (await newContext({ width: 1440, height: 900 })).newPage();
    await signedIn(page, shop);
    await expect.poll(() => brandVariable(page)).toBe(TEAL);
    await page.goto('/order/not-a-real-token');
    await expect(page.locator('app-brand-logo').first()).toBeVisible();
    await expect.poll(() => brandVariable(page)).not.toBe(TEAL);
  });

  for (const viewport of VIEWPORTS) {
    for (const style of ['light', 'cafe'] as const) {
      test(`Look page, header and login fit at ${viewport.name} in the ${style} style, even with a very long shop name`, async ({ newContext, request, platform }) => {
        const longName = 'Kapehan ng mga Magkakaibigan sa Kanto ng Tomas Morato at Scout Borromeo sa Quezon City';
        const shop = await openShop(request, platform, { planCode: 'business', name: longName });
        await shop.owner.json('PUT', 'settings/brand/look', { primaryColor: '#3730a3', themeBase: style, loginHeadline: 'Kape para sa buong barangay', footerText: 'Bukas araw-araw, 7 AM hanggang 9 PM' });
        const page = await (await newContext({ width: viewport.width, height: viewport.height })).newPage();
        await signedIn(page, shop);

        await page.goto(LOOK);
        await expect(page.getByTestId('brand-look')).toBeVisible();
        expect(overflowProblem(await measureOverflow(page))).toBeNull();
        await expect(page.getByTestId('look-save')).toBeInViewport();
        await page.screenshot({ path: `/tmp/wl-shots/look-${style}-${viewport.width}.png` });

        const header = page.getByTestId('header-brand');
        if (await header.isVisible()) {
          const box = (await header.boundingBox())!;
          expect(box.x + box.width, 'the shop name stays inside the header').toBeLessThanOrEqual(viewport.width);
        }

        await openLoginKeepingBrand(page);
        await expect(page.getByTestId('login-headline')).toBeVisible();
        expect(overflowProblem(await measureOverflow(page))).toBeNull();
        await page.screenshot({ path: `/tmp/wl-shots/login-${style}-${viewport.width}.png` });
      });
    }
  }
});
