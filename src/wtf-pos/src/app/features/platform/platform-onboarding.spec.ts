import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { PlatformService } from '@core/services';
import { PlatformOnboardingRowDto } from '@shared/models/platform.models';
import { of, throwError } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';
import { PlatformOnboardingComponent } from './platform-onboarding';

const row = (over: Partial<PlatformOnboardingRowDto>): PlatformOnboardingRowDto => ({
  tenantId: 't1',
  name: 'Kape Kalye',
  slug: 'kape-kalye',
  planName: 'Pro',
  status: 1,
  statusName: 'Trial',
  createdAt: '2026-11-01T00:00:00Z',
  percent: 25,
  wizardCompleted: false,
  starterMenu: 'none',
  shopDetails: true,
  menu: false,
  staff: false,
  firstOrder: false,
  firstOrderAt: null,
  daysToFirstOrder: null,
  daysSinceCreated: 9,
  stuck: true,
  inviteState: 'open',
  inviteExpiresAt: '2026-11-04T00:00:00Z',
  ownerUsername: 'ana.reyes',
  ...over,
});

const ROWS = [
  row({}),
  row({
    tenantId: 't2',
    name: 'Brew Bros',
    slug: 'brew-bros',
    status: 2,
    statusName: 'Active',
    percent: 100,
    firstOrder: true,
    firstOrderAt: '2026-11-03T00:00:00Z',
    daysToFirstOrder: 1.5,
    daysSinceCreated: 3,
    stuck: false,
    inviteState: 'accepted',
    ownerUsername: 'ben.cruz',
  }),
];

function render(rows: PlatformOnboardingRowDto[] | Error = ROWS) {
  const platform = {
    getOnboarding: vi.fn().mockReturnValue(rows instanceof Error ? throwError(() => rows) : of(rows)),
  };
  TestBed.configureTestingModule({
    imports: [PlatformOnboardingComponent],
    providers: [provideRouter([]), { provide: PlatformService, useValue: platform }],
  });
  const fixture = TestBed.createComponent(PlatformOnboardingComponent);
  fixture.detectChanges();
  const el = fixture.nativeElement as HTMLElement;
  const slugs = () =>
    Array.from(el.querySelectorAll('[data-testid^="onboarding-"][href]')).map((a) => a.getAttribute('data-testid'));

  return { fixture, el, platform, slugs };
}

describe('PlatformOnboardingComponent', () => {
  it('lists each shop with its status, invite and days to the first order, linking to the shop', () => {
    const { el, slugs } = render();

    expect(slugs()).toEqual(['onboarding-kape-kalye', 'onboarding-brew-bros']);
    const kape = el.querySelector('[data-testid="onboarding-kape-kalye"]')!;
    expect(kape.getAttribute('href')).toBe('/platform/shops/t1');
    expect(kape.textContent).toContain('Stuck');
    expect(kape.textContent).toContain('Open until');
    expect(kape.textContent).toContain('No order yet');
    expect(el.querySelector('[data-testid="onboarding-brew-bros"]')?.textContent).toContain('1.5 days');
  });

  it('sorts by a column header and flips on a second press', () => {
    const { fixture, el, slugs } = render();
    const header = (label: string) =>
      Array.from(el.querySelectorAll<HTMLButtonElement>('app-sort-header button')).find((b) =>
        b.textContent?.includes(label),
      )!;

    header('Progress').click();
    fixture.detectChanges();
    expect(slugs()).toEqual(['onboarding-kape-kalye', 'onboarding-brew-bros']);

    header('Progress').click();
    fixture.detectChanges();
    expect(slugs()).toEqual(['onboarding-brew-bros', 'onboarding-kape-kalye']);
  });

  it('filters stuck shops, by invite state and by the search box', () => {
    const { fixture, el, slugs } = render();

    el.querySelector<HTMLInputElement>('[data-testid="filter-stuck"]')!.click();
    fixture.detectChanges();
    expect(slugs()).toEqual(['onboarding-kape-kalye']);

    el.querySelector<HTMLInputElement>('[data-testid="filter-stuck"]')!.click();
    el.querySelector<HTMLInputElement>('[data-testid="filter-invite-accepted"]')!.click();
    fixture.detectChanges();
    expect(slugs()).toEqual(['onboarding-brew-bros']);

    el.querySelector<HTMLInputElement>('[data-testid="filter-invite-accepted"]')!.click();
    const search = el.querySelector<HTMLInputElement>('input[type="search"]')!;
    search.value = 'ana';
    search.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    expect(slugs()).toEqual(['onboarding-kape-kalye']);
  });

  it('says so when the list cannot load', () => {
    const { el } = render(new Error('down'));

    expect(el.querySelector('[role="alert"]')?.textContent).toContain('Could not load onboarding');
  });
});
