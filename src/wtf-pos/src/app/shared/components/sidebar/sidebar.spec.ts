import { TestBed } from '@angular/core/testing';
import { NeedsAttentionService } from '@core/services/needs-attention.service';
import { NavigationEnd, Router, provideRouter } from '@angular/router';
import {
  AuthLoadingService,
  AuthService,
  ConversationInboxService,
  ConnectivityService,
  ImageCacheService,
} from '@core/services';
import { AppRoutes } from '@shared/constants/app-routes';
import { Observable, of, throwError } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createShellFakes, flushAsync } from '../../../testing/shell-components-testing';
import { SidebarComponent } from './sidebar';

describe('SidebarComponent', () => {
  const CACHE_KEY = 'wtf_me_cache';

  let narrow = false;
  let widthListeners: ((event: { matches: boolean }) => void)[] = [];

  beforeEach(() => {
    localStorage.clear();
    narrow = false;
    widthListeners = [];
    vi.stubGlobal('matchMedia', () => ({
      get matches(): boolean {
        return narrow;
      },
      addEventListener: (_: string, fn: (event: { matches: boolean }) => void): void => {
        widthListeners.push(fn);
      },
      removeEventListener: (): void => undefined,
    }));
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
    localStorage.clear();
  });

  async function setup(
    me?: Observable<{ firstName: string; lastName: string; imageUrl?: string | null }>,
    denied: string[] = [],
  ) {
    const fakes = createShellFakes(me);
    denied.forEach((name) => (fakes.permissions[name] = false));
    TestBed.configureTestingModule({
      providers: [
        { provide: NeedsAttentionService, useValue: { total: () => 0, awaiting: () => 0, held: () => 0, unsynced: () => 0, start: () => undefined, stop: () => undefined, refresh: () => undefined } },
        provideRouter([]),
        { provide: AuthService, useValue: fakes.auth },
        { provide: ConversationInboxService, useValue: fakes.inbox },
        { provide: ConnectivityService, useValue: fakes.connectivity },
        { provide: ImageCacheService, useValue: fakes.imageCache },
      ],
    });
    const router = TestBed.inject(Router);
    const navigate = vi.spyOn(router, 'navigateByUrl').mockResolvedValue(true);
    const loading = TestBed.inject(AuthLoadingService);
    const fixture = TestBed.createComponent(SidebarComponent);
    fixture.detectChanges(false);
    await flushAsync();
    await fixture.whenStable();
    // Profile fields are plain properties set after an await, so mark the view dirty explicitly.
    fixture.changeDetectorRef.markForCheck();
    fixture.detectChanges(false);
    const el = fixture.nativeElement as HTMLElement;
    const byText = (selector: string, label: string) =>
      [...el.querySelectorAll(selector)].find((n) => n.textContent!.includes(label)) as
        | HTMLElement
        | undefined;
    const linkLabels = () =>
      [...el.querySelectorAll('nav a')].map((a) => a.textContent!.replace(/\s+/g, ' ').trim());
    return { fixture, el, fakes, router, navigate, loading, byText, linkLabels };
  }

  describe('which order link is lit', () => {
    const lit = (el: HTMLElement) =>
      [...el.querySelectorAll('nav a.sidebar-active')].map((a) =>
        a.textContent!.replace(/\s+/g, ' ').trim(),
      );

    it.each([
      ['/orders/list', ['Orders']],
      ['/orders/details/abc', ['Orders']],
      ['/orders/editor/abc', ['New Order']],
      ['/orders/editor?offline=OFF-1', ['New Order']],
      ['/orders/editor', ['New Order']],
    ])('at %s', async (url, expected) => {
      const { fixture, el, router } = await setup();
      router.resetConfig([{ path: '**', children: [] }]);
      (router.navigateByUrl as unknown as { mockRestore?: () => void }).mockRestore?.();
      await router.navigateByUrl(url);
      await fixture.whenStable();
      fixture.detectChanges(false);
      expect(lit(el)).toEqual(expected);
    });
  });

  describe('the envelope', () => {
    it('sits in the top row beside the logo, above the user block', async () => {
      const { el, fakes } = await setup();

      const top = el.querySelector('aside > div')!;
      expect(top.querySelector('app-staff-envelope [data-envelope]')).not.toBeNull();
      expect(top.textContent).toContain('WTF');
      expect(fakes.inbox.start).toHaveBeenCalledTimes(1);
    });

    it('stacks under the logo when the sidebar is collapsed', async () => {
      const { el, fixture } = await setup();
      const aside = el.querySelector('aside') as HTMLElement;
      const row = aside.querySelector('aside > div > div') as HTMLElement;
      expect(row.className).toContain('justify-between');

      (fixture.componentInstance as unknown as { isCollapsed: { set: (v: boolean) => void } }).isCollapsed.set(true);
      fixture.detectChanges();

      expect(row.className).toContain('flex-col');
      expect(row.className).not.toContain('justify-between');
    });
  });

  it('loads the profile and shows name and role', async () => {
    const { el, loading, fakes } = await setup();
    expect(fakes.auth.getMe).toHaveBeenCalledTimes(1);
    expect(el.textContent).toContain('Jane Doe');
    expect(el.textContent).toContain('Admin');
    expect(loading.loadingProfile()).toBe(false);
    expect(JSON.parse(localStorage.getItem(CACHE_KEY)!).firstName).toBe('Jane');
  });

  it('shows the resolved avatar image when the profile has one', async () => {
    const { el, fakes } = await setup(
      of({ firstName: 'A', lastName: 'B', imageUrl: 'http://x/a.png' }),
    );
    expect(fakes.imageCache.cacheUrl).toHaveBeenCalledWith('http://x/a.png');
    expect(el.querySelector('img:not(.app-brand-logo)')!.getAttribute('src')).toBe('resolved:http://x/a.png');
  });

  it('falls back to the cached profile on error', async () => {
    localStorage.setItem(CACHE_KEY, JSON.stringify({ firstName: 'Old', lastName: 'Me' }));
    const { el, loading } = await setup(throwError(() => new Error('x')));
    expect(el.textContent).toContain('Old Me');
    expect(loading.loadingProfile()).toBe(false);
  });

  it('uses defaults when the cache is corrupted', async () => {
    localStorage.setItem(CACHE_KEY, 'nope');
    const { el } = await setup(throwError(() => new Error('x')));
    expect(el.textContent).toContain('User');
  });

  it('reloads on meRefresh$', async () => {
    const { fakes } = await setup();
    fakes.meRefresh$.next();
    await flushAsync();
    expect(fakes.auth.getMe).toHaveBeenCalledTimes(2);
  });

  it('shows online and offline status', async () => {
    const { fixture, el, fakes } = await setup();
    const status = (): string => el.querySelector('[data-testid="sidebar-status"]')?.textContent?.trim() ?? '';
    expect(status()).toBe('Online');
    fakes.connectivity.isOnline.set(false);
    fixture.detectChanges();
    expect(status()).toBe('Offline');
  });

  it('shows permitted navigation entries', async () => {
    const { linkLabels } = await setup();
    const labels = linkLabels().join('|');
    expect(labels).toContain('Dashboard');
    expect(labels).toContain('New Order');
    expect(labels).toContain('Orders');
    expect(labels).toContain('Inventory');
    expect(labels).toContain('Management');
    expect(labels).not.toContain('Items');
    expect(labels).not.toContain('Products');
  });

  it('hides sections the user cannot access', async () => {
    const { linkLabels, el } = await setup(undefined, [
      'canWriteOrders',
      'canReadInventory',
      'canReadManagement',
      'canOpenManagementMenu',
    ]);
    const labels = linkLabels().join('|');
    expect(labels).not.toContain('New Order');
    expect(el.textContent).not.toContain('Inventory');
    expect(el.textContent).not.toContain('Management');
  });

  it('offers the Dashboard only to roles that can open it', async () => {
    const { linkLabels } = await setup(undefined, ['canReadManagement', 'canOpenManagementMenu']);

    expect(linkLabels().join('|')).not.toContain('Dashboard');
  });

  it('hides individual items without permission', async () => {
    const { linkLabels } = await setup(undefined, ['canReadProducts']);
    expect(linkLabels().join('|')).not.toContain('Products');
  });

  it('has single Inventory and Management entries that open their hubs', async () => {
    const { el } = await setup();

    expect(el.querySelector('[data-testid="sidebar-inventory"]')?.getAttribute('href')).toBe('/inventory');
    expect(el.querySelector('[data-testid="sidebar-management"]')?.getAttribute('href')).toBe('/management');
    expect(el.querySelector('.grid[class*="grid-rows-"]')).toBeNull();
  });

  it('collapses and expands the sidebar', async () => {
    const { fixture, el } = await setup();
    const aside = el.querySelector('aside')!;
    const toggle = () => el.querySelector('[aria-label$="sidebar"]') as HTMLButtonElement;

    expect(aside.classList).toContain('w-60');
    expect(toggle().getAttribute('aria-label')).toBe('Collapse sidebar');
    const accountName = (): string => el.querySelector('[data-testid="sidebar-account-name"]')?.textContent?.trim() ?? '';
    expect(accountName()).not.toBe('');

    toggle().click();
    fixture.detectChanges();
    expect(aside.classList).toContain('w-21');
    expect(aside.classList).toContain('sidebar-collapsed');
    expect(toggle().getAttribute('aria-label')).toBe('Expand sidebar');
    expect(accountName()).toBe('');

    toggle().click();
    fixture.detectChanges();
    expect(aside.classList).toContain('w-60');
  });

  it('starts collapsed between 640 and 1023 px and follows the width until the user chooses', async () => {
    narrow = true;
    const { fixture, el } = await setup();
    const aside = el.querySelector('aside')!;
    expect(aside.classList).toContain('w-21');

    widthListeners.forEach((fn) => fn({ matches: false }));
    fixture.detectChanges();
    expect(aside.classList).toContain('w-60');

    (el.querySelector('[aria-label$="sidebar"]') as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(aside.classList).toContain('w-21');

    widthListeners.forEach((fn) => fn({ matches: false }));
    fixture.detectChanges();
    expect(aside.classList).toContain('w-21');
  });

  it('keeps the account at the bottom whether the sidebar is open or collapsed', async () => {
    const { fixture, el } = await setup();
    const aside = el.querySelector('aside')!;
    const accountIsLast = (): boolean => aside.lastElementChild?.querySelector('[data-testid="sidebar-account"]') !== null;
    const menuUserInfo = (): Element | null => el.querySelector('[data-testid="sidebar-account"] [data-user-info]');

    expect(accountIsLast()).toBe(true);
    expect(menuUserInfo()).toBeNull();

    (el.querySelector('[aria-label$="sidebar"]') as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(accountIsLast()).toBe(true);
    // The collapsed rail hides the name, so the menu shows it instead
    expect(menuUserInfo()).not.toBeNull();
  });

  it('uses the same profile menu as the phone header, with the style choice inside it', async () => {
    const { fixture } = await setup();
    const el = fixture.nativeElement as HTMLElement;

    expect(el.querySelector('app-profile-menu [data-testid="menu-styles"]')).not.toBeNull();
    expect(el.querySelector('app-profile-menu [data-testid="menu-version"]')).not.toBeNull();
    expect(el.querySelector('app-theme-switcher')).toBeNull();
  });

  it('navigates to my profile', async () => {
    const { byText, navigate } = await setup();
    byText('a[role="button"]', 'My Profile')!.click();
    expect(navigate).toHaveBeenCalledWith(AppRoutes.MyProfile);
  });

  it('asks for confirmation before logging out', async () => {
    const { fixture, byText, el, fakes, navigate } = await setup();
    expect(el.querySelector('app-confirm-dialog')).toBeNull();

    byText('a[role="button"]', 'Logout')!.click();
    fixture.detectChanges();
    expect(el.querySelector('app-confirm-dialog')).toBeTruthy();
    expect(fakes.auth.logout).not.toHaveBeenCalled();

    byText('app-confirm-dialog button', 'Log out')!.click();
    fixture.detectChanges();
    expect(fakes.auth.logout).toHaveBeenCalledTimes(1);
    expect(navigate).toHaveBeenCalledWith(AppRoutes.Login, { replaceUrl: true });
    expect(el.querySelector('app-confirm-dialog')).toBeNull();
  });

  it('closes the logout dialog on cancel without logging out', async () => {
    const { fixture, byText, el, fakes } = await setup();
    byText('a[role="button"]', 'Logout')!.click();
    fixture.detectChanges();

    byText('app-confirm-dialog button', 'Cancel')!.click();
    fixture.detectChanges();
    expect(el.querySelector('app-confirm-dialog')).toBeNull();
    expect(fakes.auth.logout).not.toHaveBeenCalled();
  });

  it('blurs the focused element after navigation ends', async () => {
    const { router } = await setup();
    const input = document.createElement('input');
    document.body.appendChild(input);
    input.focus();

    (router.events as unknown as { next: (e: unknown) => void }).next(
      new NavigationEnd(1, '/a', '/a'),
    );
    expect(document.activeElement).not.toBe(input);
    input.remove();
  });

  it('ticks the clock and stops on destroy', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] });
    vi.setSystemTime(new Date('2026-01-01T10:00:00'));
    const { fixture, el } = await setup();
    const clock = (): string => el.querySelector('[data-testid="sidebar-clock"]')?.textContent?.trim() ?? '';
    expect(clock()).toBe('Thu, Jan 1 · 10:00:00 AM');

    vi.advanceTimersByTime(120000);
    fixture.detectChanges();
    expect(clock()).toBe('Thu, Jan 1 · 10:02:00 AM');

    fixture.destroy();
    expect(vi.getTimerCount()).toBe(0);
  });
});
