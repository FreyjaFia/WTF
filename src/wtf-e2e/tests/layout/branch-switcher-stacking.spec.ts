import { mkdirSync } from 'node:fs';
import { Locator, Page } from '@playwright/test';
import { expect, test } from '@fixtures/index';
import { ROUTES } from '@data/routes';
import { VIEWPORTS } from '@utils/layout';
import { unique } from '@utils/unique';

const SHOTS = process.env.E2E_VISUAL_SHOTS_DIR ?? 'test-results/branch-switcher-stacking';

async function topmostInside(page: Page, panel: Locator): Promise<boolean> {
  const box = await panel.boundingBox();
  expect(box, 'the dropdown has a box').not.toBeNull();
  const points = [
    [box!.x + 12, box!.y + 12],
    [box!.x + 12, box!.y + box!.height / 2],
    [box!.x + box!.width / 2, box!.y + 12],
  ];
  const handle = await panel.elementHandle();
  return page.evaluate(
    ([el, pts]) => (pts as number[][]).every(([x, y]) => (el as Element).contains(document.elementFromPoint(x, y))),
    [handle, points] as const,
  );
}

test.describe('open dropdowns sit above the branch switcher @layout @branches', () => {
  test('messages, notifications and the profile menu are never covered by the branch switcher', async ({ api, signIn }) => {
    const branch = await api.branches.create(unique('Z').replace(/[^A-Za-z0-9]/g, '').toUpperCase().slice(-4));
    try {
      const page = await signIn('owner');
      mkdirSync(SHOTS, { recursive: true });
      for (const viewport of VIEWPORTS) {
        await test.step(viewport.name, async () => {
          await page.setViewportSize({ width: viewport.width, height: viewport.height });
          await page.goto(ROUTES.ordersList);
          await expect(page.locator('[data-testid="branch-switcher-button"]:visible').first()).toBeVisible();

          const cases: Array<[string, Locator, Locator]> = [
            ['messages', page.locator('[data-envelope]:visible').first(), page.locator('[data-envelope-panel]')],
            ['notifications', page.locator('[data-bell]:visible').first(), page.locator('[data-bell-panel]')],
            [
              'profile',
              viewport.width < 640 ? page.locator('.navbar .avatar').first() : page.locator('[data-testid="sidebar-avatar"]'),
              page.locator('[data-testid="menu-styles"]:visible').locator('xpath=ancestor::*[contains(@class,"dropdown-content")][1]'),
            ],
          ];
          for (const [name, trigger, panel] of cases) {
            await trigger.click();
            await expect(panel).toBeVisible();
            await page.waitForTimeout(300);
            expect(await topmostInside(page, panel), `${name} dropdown is covered at ${viewport.width}`).toBe(true);
            await page.screenshot({ path: `${SHOTS}/${name}-${viewport.width}.png` });
            await page.keyboard.press('Escape');
            await page.mouse.click(viewport.width - 5, viewport.height - 5);
          }
        });
      }
    } finally {
      await api.branches.closeQuietly(branch.id);
    }
  });
});
