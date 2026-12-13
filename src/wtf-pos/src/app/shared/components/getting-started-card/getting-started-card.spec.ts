import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { AlertService, ConnectivityService, OnboardingService } from '@core/services';
import { OnboardingDto } from '@shared/models';
import { of } from 'rxjs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { GettingStartedCardComponent, GettingStartedCardMode } from './getting-started-card';

const dto = (over: Partial<OnboardingDto> = {}): OnboardingDto => ({
  visible: true,
  wizardCompleted: true,
  dismissed: false,
  percent: 50,
  isComplete: false,
  starterMenu: 'coffee',
  hiddenProductCount: 0,
  starterPreview: { categoryCount: 4, productCount: 25, sampleNames: [] },
  steps: [
    { key: 'shop-details', required: true, state: 'done' },
    { key: 'menu', required: true, state: 'done' },
    { key: 'staff', required: true, state: 'todo' },
    { key: 'first-order', required: true, state: 'todo' },
    { key: 'logo', required: false, state: 'todo' },
  ],
  ...over,
});

function render(
  state: OnboardingDto | null,
  options: { mode?: GettingStartedCardMode; canUse?: boolean; online?: boolean } = {},
) {
  const current = signal<OnboardingDto | null>(state);
  const onboarding = {
    state: current,
    canUse: () => options.canUse ?? true,
    refresh: vi.fn(),
    dismiss: vi.fn(() => {
      current.set(dto({ ...current()!, visible: false, dismissed: true }));
      return of(current()!);
    }),
    restore: vi.fn(() => {
      current.set(dto({ ...current()!, visible: true, dismissed: false }));
      return of(current()!);
    }),
  };
  TestBed.configureTestingModule({
    imports: [GettingStartedCardComponent],
    providers: [
      provideRouter([]),
      { provide: OnboardingService, useValue: onboarding },
      { provide: ConnectivityService, useValue: { isOnline: () => options.online ?? true } },
      { provide: AlertService, useValue: { error: vi.fn() } },
    ],
  });
  const fixture = TestBed.createComponent(GettingStartedCardComponent);
  fixture.componentRef.setInput('mode', options.mode ?? 'dashboard');
  fixture.detectChanges();
  const el = fixture.nativeElement as HTMLElement;
  const q = (testId: string) => el.querySelector(`[data-testid="${testId}"]`);

  return { fixture, el, onboarding, q };
}

describe('GettingStartedCardComponent', () => {
  afterEach(() => localStorage.clear());

  it('shows the progress bar with a text value and one row per step linking to its screen', () => {
    const { q, onboarding } = render(dto());
    const bar = q('getting-started-progress')!;

    expect(onboarding.refresh).toHaveBeenCalled();
    expect(bar.getAttribute('role')).toBe('progressbar');
    expect(bar.getAttribute('aria-valuenow')).toBe('50');
    expect(bar.getAttribute('aria-valuetext')).toBe('2 of 4 steps done');
    expect(q('getting-started-row-staff')?.querySelector('a')?.getAttribute('href')).toBe('/management/users');
    expect(q('getting-started-row-first-order')?.querySelector('a')?.getAttribute('href')).toBe('/orders/editor');
    expect(q('getting-started-row-menu')?.querySelector('a')).toBeNull();
  });

  it('has a one-line version for phones whose Continue goes to the next step', () => {
    const { q } = render(dto());

    expect(q('getting-started-compact')?.className).toContain('md:hidden');
    expect(q('getting-started-continue')?.getAttribute('href')).toBe('/management/users');
  });

  it('Hide dismisses the card on the dashboard, and the Shop hub offers Show again', () => {
    const dashboard = render(dto());
    (dashboard.q('getting-started-hide') as HTMLButtonElement).click();
    dashboard.fixture.detectChanges();

    expect(dashboard.onboarding.dismiss).toHaveBeenCalled();
    expect(dashboard.q('getting-started-card')).toBeNull();
    expect(dashboard.q('getting-started-hidden')).toBeNull();
    TestBed.resetTestingModule();

    const hub = render(dto({ visible: false, dismissed: true }), { mode: 'hub' });
    (hub.q('getting-started-show-again') as HTMLButtonElement).click();
    hub.fixture.detectChanges();

    expect(hub.onboarding.restore).toHaveBeenCalled();
    expect(hub.q('getting-started-card')).not.toBeNull();
  });

  it('says "You are all set" once at 100%, then stays away', () => {
    const complete = dto({ percent: 100, isComplete: true });
    const first = render(complete);

    expect(first.q('getting-started-all-set')?.textContent).toContain('You are all set');
    TestBed.resetTestingModule();

    expect(render(complete).q('getting-started-all-set')).toBeNull();
  });

  it('shows a calm offline line instead of nothing', () => {
    const { q } = render(null, { online: false });

    expect(q('getting-started-offline')?.textContent).toContain('You are offline. Getting started needs a connection.');
  });

  it('shows nothing to other roles, or when the shop has no checklist', () => {
    expect(render(dto(), { canUse: false }).el.children.length).toBe(0);
    TestBed.resetTestingModule();
    expect(render(dto({ visible: false })).el.children.length).toBe(0);
  });
});
