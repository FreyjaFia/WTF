import { mkdirSync } from 'node:fs';
import { expect, test } from '@fixtures/index';
import { ROUTES } from '@data/routes';
import { VIEWPORTS } from '@utils/layout';

const SHOTS = process.env.E2E_VISUAL_SHOTS_DIR ?? 'test-results/sidebar-account-row';

test.describe('the sidebar account row and the header icons @layout', () => {
  for (const viewport of VIEWPORTS.filter((v) => v.width >= 640)) {
    for (const collapsed of [false, true]) {
      test(`${viewport.name}, sidebar ${collapsed ? 'collapsed' : 'open'}: the account is the last row, its menu opens fully on screen, and nothing in the top row is cut off`, async ({ signIn }) => {
        const page = await signIn('owner');
        mkdirSync(SHOTS, { recursive: true });
        await page.setViewportSize({ width: viewport.width, height: viewport.height });
        await page.goto(ROUTES.ordersList);

        const aside = page.locator('aside.app-sidebar');
        const isCollapsed = (await aside.getAttribute('class'))?.includes('sidebar-collapsed') ?? false;
        if (isCollapsed !== collapsed) {
          await page.getByRole('button', { name: collapsed ? 'Collapse sidebar' : 'Expand sidebar' }).click();
        }

        const asideBox = (await aside.boundingBox())!;
        await expect(page.locator('[data-testid="sidebar-footer"]')).toBeVisible();
        const profile = page.locator('[data-testid="sidebar-account"] > [role="button"]');
        await expect(profile).toBeVisible();
        const profileBox = (await profile.boundingBox())!;
        expect(profileBox.y + profileBox.height, 'the account row sits at the bottom edge').toBeGreaterThan(asideBox.y + asideBox.height - 24);

        const collapseButton = page.getByRole('button', { name: collapsed ? 'Expand sidebar' : 'Collapse sidebar' });
        const buttonBox = (await collapseButton.boundingBox())!;
        expect(Math.min(buttonBox.width, buttonBox.height), 'the collapse button is big enough to tap').toBeGreaterThanOrEqual(32);

        await expect(aside).not.toContainText('POS');
        await expect(aside.locator('[data-testid="sidebar-version"]')).toHaveCount(0);

        const brandBox = (await aside.locator('[data-testid="sidebar-brand-link"]').boundingBox())!;
        expect(brandBox.x + brandBox.width, 'a long shop name stays inside the sidebar').toBeLessThanOrEqual(asideBox.x + asideBox.width + 0.5);
        const icons = await aside.locator('app-staff-envelope, app-needs-attention-button, app-notification-bell').evaluateAll((els) =>
          els.map((el) => el.getBoundingClientRect()).filter((r) => r.width > 0),
        );
        expect(icons.length, 'the messages and bell icons show').toBeGreaterThanOrEqual(2);
        for (const icon of icons) {
          expect(icon.right, 'the icons stay inside the sidebar').toBeLessThanOrEqual(asideBox.x + asideBox.width + 0.5);
          if (!collapsed) {
            expect(icon.left, 'the icons do not overlap the brand').toBeGreaterThanOrEqual(brandBox.x + brandBox.width - 0.5);
          }
        }

        await profile.click();
        const menu = aside.locator('app-profile-menu .dropdown-content');
        await expect(menu).toBeVisible();
        await page.waitForTimeout(300);
        const menuBox = (await menu.boundingBox())!;
        expect(menuBox.y, 'the menu is not cut off at the top').toBeGreaterThanOrEqual(0);
        expect(menuBox.y + menuBox.height, 'the menu opens above the account row').toBeLessThanOrEqual(profileBox.y + 1);
        expect(menuBox.x + menuBox.width, 'the menu is not cut off at the right').toBeLessThanOrEqual(viewport.width);
        await expect(menu.locator('[data-testid="menu-version"]')).toBeVisible();
        await expect(menu.locator('[data-testid="menu-version"]')).toHaveText(/^v\d+\.\d+\.\d+/);
        if (collapsed) {
          await expect(menu.locator('[data-user-info]')).toBeVisible();
        } else {
          await expect(menu.locator('[data-user-info]')).toHaveCount(0);
          await expect(page.locator('[data-testid="sidebar-clock"]')).toHaveText(/\w{3}, \w{3} \d{1,2} · \d{1,2}:\d{2}:\d{2} [AP]M/);
          await expect(page.locator('[data-testid="sidebar-status"]')).toHaveText('Online');
        }

        await page.screenshot({ path: `${SHOTS}/sidebar-account-${viewport.width}-${collapsed ? 'collapsed' : 'open'}.png` });
      });
    }
  }
});
