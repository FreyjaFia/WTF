import { computed, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { AlertService, OnboardingService } from '@core/services';
import { of } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';
import { StarterMenuBannerComponent } from './starter-menu-banner';

function render(hidden: number, canUse = true) {
  const count = signal(hidden);
  const onboarding = {
    hiddenProductCount: computed(() => count()),
    canUse: () => canUse,
    refresh: vi.fn(),
    publishMenu: vi.fn(() => {
      count.set(0);
      return of({});
    }),
  };
  const alerts = { success: vi.fn(), error: vi.fn() };
  TestBed.configureTestingModule({
    imports: [StarterMenuBannerComponent],
    providers: [
      { provide: OnboardingService, useValue: onboarding },
      { provide: AlertService, useValue: alerts },
    ],
  });
  const fixture = TestBed.createComponent(StarterMenuBannerComponent);
  const published = vi.fn();
  const review = vi.fn();
  fixture.componentInstance.published.subscribe(published);
  fixture.componentInstance.review.subscribe(review);
  fixture.detectChanges();
  const el = fixture.nativeElement as HTMLElement;

  return { fixture, el, onboarding, published, review, alerts };
}

describe('StarterMenuBannerComponent', () => {
  it('says how many products are hidden until the menu is published', () => {
    const { el, onboarding } = render(12);

    expect(onboarding.refresh).toHaveBeenCalled();
    expect(el.querySelector('[data-testid="starter-menu-banner"]')?.textContent).toContain(
      '12 products are hidden until you publish your menu.',
    );
  });

  it('shows nothing without hidden products or for other roles', () => {
    expect(render(0).el.querySelector('[data-testid="starter-menu-banner"]')).toBeNull();
    TestBed.resetTestingModule();
    expect(render(5, false).el.querySelector('[data-testid="starter-menu-banner"]')).toBeNull();
  });

  it('asks before publishing, naming the count, then publishes', () => {
    const { fixture, el, onboarding, published } = render(12);

    el.querySelector<HTMLButtonElement>('[data-testid="starter-menu-publish"]')!.click();
    fixture.detectChanges();
    const dialog = el.querySelector('app-confirm-dialog')!;
    expect(dialog.textContent).toContain('12 hidden products will show');

    Array.from(dialog.querySelectorAll('button'))
      .find((b) => b.textContent?.trim() === 'Publish menu')!
      .click();
    fixture.detectChanges();

    expect(onboarding.publishMenu).toHaveBeenCalled();
    expect(published).toHaveBeenCalled();
    expect(el.querySelector('[data-testid="starter-menu-banner"]')).toBeNull();
  });

  it('Review prices asks the list to show the hidden products', () => {
    const { el, review } = render(3);

    el.querySelector<HTMLButtonElement>('[data-testid="starter-menu-review"]')!.click();

    expect(review).toHaveBeenCalled();
  });
});
