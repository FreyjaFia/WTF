import { computed, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { AlertService, OnboardingService } from '@core/services';
import { of } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';
import { EmptyMenuStateComponent } from './empty-menu-state';

function render(canUse: boolean, hidden = 0) {
  const count = signal(hidden);
  const onboarding = {
    canUse: () => canUse,
    hiddenProductCount: computed(() => count()),
    refresh: vi.fn(),
    publishMenu: vi.fn(() => of({})),
  };
  TestBed.configureTestingModule({
    imports: [EmptyMenuStateComponent],
    providers: [
      provideRouter([]),
      { provide: OnboardingService, useValue: onboarding },
      { provide: AlertService, useValue: { success: vi.fn(), error: vi.fn() } },
    ],
  });
  const fixture = TestBed.createComponent(EmptyMenuStateComponent);
  const published = vi.fn();
  fixture.componentInstance.published.subscribe(published);
  fixture.detectChanges();

  return { fixture, el: fixture.nativeElement as HTMLElement, onboarding, published };
}

describe('EmptyMenuStateComponent', () => {
  it('tells an owner the menu is empty and offers Add products when nothing waits to be published', () => {
    const { el } = render(true, 0);

    expect(el.textContent).toContain('Your menu is empty.');
    expect(el.textContent).toContain('Add products or publish your starter menu.');
    expect(el.querySelector('[data-testid="empty-menu-add"]')?.getAttribute('href')).toBe('/management/products/new');
    expect(el.querySelector('[data-testid="empty-menu-publish"]')).toBeNull();
  });

  it('offers Publish menu when starter products are hidden, and publishes after the confirm', () => {
    const { fixture, el, onboarding, published } = render(true, 25);

    el.querySelector<HTMLButtonElement>('[data-testid="empty-menu-publish"]')!.click();
    fixture.detectChanges();
    expect(el.querySelector('app-confirm-dialog')?.textContent).toContain('25 hidden products');

    Array.from(el.querySelectorAll<HTMLButtonElement>('app-confirm-dialog button'))
      .find((b) => b.textContent?.trim() === 'Publish menu')!
      .click();
    fixture.detectChanges();

    expect(onboarding.publishMenu).toHaveBeenCalled();
    expect(published).toHaveBeenCalled();
  });

  it('tells other roles whom to ask', () => {
    const { el } = render(false, 25);

    expect(el.textContent).toContain('Ask your manager to publish the menu');
    expect(el.querySelector('button')).toBeNull();
  });
});
