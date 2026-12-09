import { expect, test } from '@fixtures/index';
import { Api } from '@api/index';
import { testPassword } from '@data/env';
import { ROUTES } from '@data/routes';
import { LoginPage } from '@pages/login.page';
import { DetailsActions, ManagementListPage } from '@pages/management.page';
import { VIEWPORTS, measureOverflow, overflowProblem } from '@utils/layout';
import { go } from '@utils/navigation';
import { unique } from '@utils/unique';

const SHOTS = 'test-results/login-lockout';
const WRONG = 'definitely-not-it';

async function lock(api: Api, username: string): Promise<void> {
  for (let attempt = 1; attempt <= 5; attempt++) {
    const response = await api.client.login(username, WRONG);
    expect(response.status(), `wrong password ${attempt}`).toBe(attempt < 5 ? 401 : 429);
  }
}

test.describe('login lockout @auth', () => {
  test('five wrong passwords lock the name, the right password is refused during the lock, and the answer says how long', async ({ api }) => {
    const user = await api.users.create();

    for (let attempt = 1; attempt <= 4; attempt++) {
      const wrong = await api.client.login(user.username, WRONG);
      expect(wrong.status()).toBe(401);
      expect(await wrong.json()).toEqual({ code: 'invalid_credentials' });
    }

    const fifth = await api.client.login(user.username, WRONG);
    expect(fifth.status()).toBe(429);
    const body = await fifth.json();
    expect(body.code).toBe('locked');
    expect(body.retryAfterSeconds).toBeGreaterThan(14 * 60);
    expect(body.retryAfterSeconds).toBeLessThanOrEqual(15 * 60);
    expect(Number(fifth.headers()['retry-after'])).toBe(body.retryAfterSeconds);

    const right = await api.client.login(user.username, testPassword());
    expect(right.status()).toBe(429);
  });

  test('a name that does not exist locks in exactly the same way', async ({ api }) => {
    const invented = unique('nobody').replace(/\s/g, '-');

    await lock(api, invented);

    const again = await api.client.login(invented, testPassword());
    expect(again.status()).toBe(429);
    expect((await again.json()).code).toBe('locked');
  });

  test('a lock on one person does not touch anyone else', async ({ api }) => {
    const locked = await api.users.create();
    const other = await api.users.create();
    await lock(api, locked.username);

    expect((await api.client.login(other.username, testPassword())).status()).toBe(200);
  });

  test('the lock is the same for the typed name in any letter case', async ({ api }) => {
    const user = await api.users.create();
    await lock(api, user.username.toUpperCase());

    expect((await api.client.login(user.username, testPassword())).status()).toBe(429);
  });

  test('an admin unlocks the person, who can sign in at once', async ({ api }) => {
    const user = await api.users.create();
    await lock(api, user.username);

    const unlock = await api.client.call('owner', 'POST', `users/${user.id}/unlock`);

    expect(unlock.status()).toBe(204);
    expect((await api.client.login(user.username, testPassword())).status()).toBe(200);
  });

  test('a cashier cannot unlock anyone', async ({ api }) => {
    const user = await api.users.create();
    await lock(api, user.username);

    const unlock = await api.client.call('cashier', 'POST', `users/${user.id}/unlock`);

    expect(unlock.status()).toBe(403);
    expect((await api.client.login(user.username, testPassword())).status()).toBe(429);
  });

  test('the owner is told in the bell, once, and the lock and its failures are in the audit log', async ({ api }) => {
    const user = await api.users.create();
    await lock(api, user.username);
    await api.client.login(user.username, WRONG);

    const rows = await api.client.json<{ items: Array<{ kind: string; subjectId: string | null; title: string; body: string; path: string | null }> }>(
      'owner', 'GET', 'notifications?pageSize=100');
    const about = rows.items.filter((row) => row.kind === 'UserLocked' && row.subjectId === user.id);
    expect(about).toHaveLength(1);
    expect(about[0].title).toBe('Account locked');
    expect(about[0].body).toContain('was locked out after 5 wrong passwords');
    expect(about[0].path).toBe(`/management/users/edit/${user.id}`);

    const audit = await api.client.json<{ items: Array<{ action: string; entityId: string }> }>('owner', 'GET', 'audit-logs?pageSize=100');
    const mine = audit.items.filter((row) => row.entityId === user.id).map((row) => row.action);
    expect(mine.filter((action) => action === 'UserLoginFailed')).toHaveLength(5);
    expect(mine.filter((action) => action === 'UserLocked')).toHaveLength(1);
  });

  for (const viewport of VIEWPORTS) {
    test(`the login page shows the lock with a countdown and keeps Sign In off at ${viewport.name}`, async ({ api, newContext }) => {
      const user = await api.users.create();
      await lock(api, user.username);
      const context = await newContext({ width: viewport.width, height: viewport.height });
      const page = await context.newPage();
      const login = new LoginPage(page);

      await login.signIn(user.username, testPassword());

      const locked = page.getByTestId('login-locked');
      await expect(locked).toContainText('This account is locked after too many wrong passwords');
      await expect(locked).toContainText('ask the shop owner to unlock it');
      await expect(page.getByTestId('login-lock-countdown')).toHaveText(/^1[45]:\d\d$/);
      await expect(login.submit).toBeDisabled();
      expect(overflowProblem(await measureOverflow(page))).toBeNull();
      await page.screenshot({ path: `${SHOTS}/login-locked-${viewport.width}.png`, fullPage: true });
    });

    test(`an admin sees Locked in the Users list and unlocks from the editor at ${viewport.name}`, async ({ api, signIn }) => {
      const user = await api.users.create();
      await lock(api, user.username);
      const page = await signIn('owner');
      await page.setViewportSize({ width: viewport.width, height: viewport.height });
      const list = new ManagementListPage(page, ROUTES.users);

      await list.open();
      await list.find(user.username);
      await expect(page.locator('[data-testid="user-locked-badge"]:visible').first()).toBeVisible();
      await page.screenshot({ path: `${SHOTS}/users-locked-${viewport.width}.png`, fullPage: true });

      await go(page, `/management/users/edit/${user.id}`);
      const unlock = page.getByTestId('unlock-user');
      await expect(unlock).toBeVisible();
      await unlock.click();
      const dialog = new DetailsActions(page);
      await expect(dialog.dialog).toContainText('Unlock ');
      await page.screenshot({ path: `${SHOTS}/unlock-dialog-${viewport.width}.png`, fullPage: true });
      await dialog.dialogButton('Unlock').click();

      await expect(unlock).toBeHidden();
      expect((await api.client.login(user.username, testPassword())).status()).toBe(200);
      await list.open();
      await list.find(user.username);
      await expect(page.locator('[aria-label^="View details for"]').filter({ visible: true })).toHaveCount(1);
      await expect(page.locator('[data-testid="user-locked-badge"]:visible')).toHaveCount(0);
    });
  }
});
