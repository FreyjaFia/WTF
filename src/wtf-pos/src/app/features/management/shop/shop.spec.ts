import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { AlertService, AuthService, ConnectivityService, OnboardingService } from '@core/services';
import { OnboardingDto } from '@shared/models';
import { of } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';
import { ShopComponent } from './shop';

describe('ShopComponent', () => {
  function setup(brand: boolean, plan: boolean, onboarding: Partial<OnboardingDto> | null = null) {
    const state = signal<OnboardingDto | null>(onboarding as OnboardingDto | null);
    const restore = vi.fn(() => of(state()!));
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: AuthService, useValue: { canManageBrand: () => brand, canManageSubscription: () => plan } },
        { provide: OnboardingService, useValue: { state, canUse: () => true, refresh: vi.fn(), restore, dismiss: vi.fn() } },
        { provide: ConnectivityService, useValue: { isOnline: () => true } },
        { provide: AlertService, useValue: { error: vi.fn() } },
      ],
    });
    const fixture = TestBed.createComponent(ShopComponent);
    fixture.detectChanges();
    return { el: fixture.nativeElement as HTMLElement, restore };
  }

  const link = (el: HTMLElement, id: string) => el.querySelector(`[data-testid="shop-card-${id}"]`);

  it('lists a card for each section, like the Setup page, linking to its own page', () => {
    const { el } = setup(true, true);
    expect(el.querySelector('h1')?.textContent).toContain('Shop');
    expect(link(el, 'branding')?.getAttribute('href')).toBe('/management/shop/branding');
    expect(link(el, 'plan')?.getAttribute('href')).toBe('/management/shop/plan');
  });

  it('only lists the sections the person may use', () => {
    const { el } = setup(true, false);
    expect(link(el, 'branding')).not.toBeNull();
    expect(link(el, 'plan')).toBeNull();
  });

  it('keeps Getting started reachable after it was hidden, with Show again', () => {
    const { el, restore } = setup(true, true, { visible: false, dismissed: true, isComplete: false, steps: [] });
    const card = el.querySelector('[data-testid="getting-started-hidden"]');

    expect(card?.textContent).toContain('Getting started');
    el.querySelector<HTMLButtonElement>('[data-testid="getting-started-show-again"]')!.click();
    expect(restore).toHaveBeenCalled();
  });
});
