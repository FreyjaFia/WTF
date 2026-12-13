import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { unsavedChangesGuard } from '@core/guards/unsaved-changes.guard';
import { AlertService, BrandService, OnboardingService, UserService } from '@core/services';
import { BrandDto, OnboardingDto, UserRoleEnum } from '@shared/models';
import { of } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';
import { GettingStartedComponent } from './getting-started';

@Component({ template: '<p>Dashboard</p>' })
class DashboardStubComponent {}

const brand: BrandDto = {
  shopName: 'Kape Kalye',
  shortName: null,
  tagline: null,
  logoUrl: null,
  address: null,
  phone: null,
  email: null,
  receiptHeader: null,
  receiptFooter: null,
  registrationText: null,
  primaryColor: '#2f6b4f',
};

const dto = (over: Partial<OnboardingDto> = {}): OnboardingDto => ({
  visible: true,
  wizardCompleted: false,
  dismissed: false,
  percent: 0,
  isComplete: false,
  starterMenu: 'none',
  hiddenProductCount: 0,
  starterPreview: { categoryCount: 4, productCount: 25, sampleNames: ['Kapeng Barako', 'Spanish Latte', 'Ensaymada'] },
  steps: [],
  ...over,
});

async function setup(url = '/getting-started') {
  const state = signal<OnboardingDto | null>(dto());
  const answer = (next: OnboardingDto) => {
    state.set(next);
    return of(next);
  };
  const onboarding = {
    state,
    load: vi.fn(() => of(state()!)),
    refresh: vi.fn(),
    chooseStarterMenu: vi.fn((choice: 'blank' | 'coffee') =>
      answer(dto({ starterMenu: choice, hiddenProductCount: choice === 'coffee' ? 25 : 0 })),
    ),
    publishMenu: vi.fn(() => answer(dto({ starterMenu: 'coffee', hiddenProductCount: 0 }))),
    skipStep: vi.fn(() => of(state()!)),
    completeWizard: vi.fn(() => answer(dto({ wizardCompleted: true }))),
  };
  const brandService = {
    getForEdit: vi.fn(() => of(brand)),
    save: vi.fn((body: BrandDto) => of(body)),
    uploadLogo: vi.fn(),
  };
  const users = {
    createUser: vi.fn(() => of({ id: 'u9', firstName: 'Lito', lastName: 'Santos', username: 'lito', roleId: 2 })),
  };
  const alerts = { success: vi.fn(), error: vi.fn() };

  TestBed.configureTestingModule({
    providers: [
      provideRouter([
        {
          path: 'getting-started',
          component: GettingStartedComponent,
          canDeactivate: [unsavedChangesGuard],
          children: [
            { path: '', redirectTo: 'shop', pathMatch: 'full' },
            { path: 'shop', children: [] },
            { path: 'menu', children: [] },
            { path: 'staff', children: [] },
          ],
        },
        { path: 'dashboard', component: DashboardStubComponent },
      ]),
      { provide: OnboardingService, useValue: onboarding },
      { provide: BrandService, useValue: brandService },
      { provide: UserService, useValue: users },
      { provide: AlertService, useValue: alerts },
    ],
  });

  const harness = await RouterTestingHarness.create();
  await harness.navigateByUrl(url);
  const router = TestBed.inject(Router);
  const el = harness.routeNativeElement as HTMLElement;
  const settle = async () => {
    await harness.fixture.whenStable();
    harness.detectChanges();
  };
  const click = async (testId: string) => {
    el.querySelector<HTMLButtonElement>(`[data-testid="${testId}"]`)!.click();
    await settle();
  };
  const type = async (id: string, value: string) => {
    const input = el.querySelector<HTMLInputElement | HTMLTextAreaElement>(`#${id}`)!;
    input.value = value;
    input.dispatchEvent(new Event('input'));
    await settle();
  };
  const heading = () => el.querySelector('[data-testid="wizard-heading"]')?.textContent?.trim();
  const discardDialog = () => document.querySelector('app-confirm-dialog');

  return { harness, router, el, onboarding, brandService, users, alerts, settle, click, type, heading, discardDialog };
}

describe('GettingStartedComponent', () => {
  it('opens on step 1 of 3 with the shop name and marks the current step', async () => {
    const { el, router, heading } = await setup();

    expect(router.url).toBe('/getting-started/shop');
    expect(heading()).toBe('Your shop details');
    expect(el.querySelector('[data-testid="wizard-step-count"]')?.textContent).toContain('Step 1 of 3');
    expect(el.querySelector('[data-testid="wizard-progress-shop"]')?.getAttribute('aria-current')).toBe('step');
    expect(el.querySelector('[data-testid="wizard-progress-menu"]')?.getAttribute('aria-current')).toBeNull();
    expect(el.querySelector('[data-testid="wizard-shop-name"]')?.textContent).toContain('Kape Kalye');
  });

  it('saves phone and address with the brand on Next, then shows the menu step', async () => {
    const { router, brandService, click, type, heading } = await setup();

    await type('wizard-phone', '0917 123 4567');
    await type('wizard-address', '12 Mabini St, Quezon City');
    await click('wizard-next');

    expect(brandService.save).toHaveBeenCalledWith(
      expect.objectContaining({ shopName: 'Kape Kalye', phone: '0917 123 4567', address: '12 Mabini St, Quezon City' }),
    );
    expect(router.url).toBe('/getting-started/menu');
    expect(heading()).toBe('Your menu');
  });

  it('chooses the coffee starter, shows the preview, and publishes the hidden products', async () => {
    const { el, onboarding, click } = await setup('/getting-started/menu');

    expect(el.querySelector('[data-testid="wizard-menu-coffee"]')?.textContent).toContain('25 products');
    expect(el.querySelector('[data-testid="wizard-menu-coffee"]')?.textContent).toContain('Prices are examples');

    await click('wizard-menu-coffee');
    expect(onboarding.chooseStarterMenu).toHaveBeenCalledWith('coffee');
    expect(el.querySelector('[data-testid="wizard-publish-panel"]')?.textContent).toContain('25 products are hidden');
    expect(el.querySelector<HTMLButtonElement>('[data-testid="wizard-menu-blank"]')!.disabled).toBe(true);

    await click('wizard-publish');
    expect(onboarding.publishMenu).toHaveBeenCalled();
    expect(el.textContent).toContain('Your menu is published.');
  });

  it('Skip for now on the menu step records the skip and moves on', async () => {
    const { router, onboarding, click } = await setup('/getting-started/menu');

    await click('wizard-skip');

    expect(onboarding.skipStep).toHaveBeenCalledWith('menu');
    expect(router.url).toBe('/getting-started/staff');
  });

  it('on the staff step "Add later" skips the step, completes the wizard and goes to the dashboard', async () => {
    const { el, router, onboarding, click } = await setup('/getting-started/staff');

    expect(el.querySelector('[data-testid="wizard-skip"]')?.textContent?.trim()).toBe('Add later');
    await click('wizard-skip');

    expect(onboarding.skipStep).toHaveBeenCalledWith('staff');
    expect(onboarding.completeWizard).toHaveBeenCalled();
    expect(router.url).toBe('/dashboard');
  });

  it('adds the first cashier and shows the first password once before finishing', async () => {
    const { el, router, users, onboarding, click, type, settle } = await setup('/getting-started/staff');

    await type('wizard-first-name', 'Lito');
    await type('wizard-last-name', 'Santos');
    await type('wizard-username', 'lito');
    expect(el.querySelector('[data-testid="wizard-next"]')?.textContent).toContain('Add cashier');
    await click('wizard-next');

    expect(users.createUser).toHaveBeenCalledWith(
      expect.objectContaining({ firstName: 'Lito', lastName: 'Santos', username: 'lito', roleId: UserRoleEnum.Cashier }),
    );
    const password = (users.createUser.mock.calls[0] as unknown[])[0] as { password: string };
    expect(password.password).toHaveLength(12);
    expect(el.querySelector('[data-testid="secret-password"]')?.textContent).toBe(password.password);
    expect(onboarding.completeWizard).not.toHaveBeenCalled();

    Array.from(el.querySelectorAll<HTMLButtonElement>('app-secret-dialog button'))
      .find((b) => b.textContent?.trim() === 'Done')!
      .click();
    await settle();

    expect(onboarding.completeWizard).toHaveBeenCalled();
    expect(router.url).toBe('/dashboard');
  });

  it('Back on a dirty step asks "Discard Changes?" and stays when kept', async () => {
    const { router, click, type, settle, discardDialog, heading } = await setup('/getting-started/staff');

    await type('wizard-first-name', 'Lito');
    await click('wizard-back');

    expect(discardDialog()?.textContent).toContain('Discard Changes?');
    Array.from(discardDialog()!.querySelectorAll('button'))
      .find((b) => b.textContent?.trim() === 'Keep Editing')!
      .click();
    await settle();
    expect(router.url).toBe('/getting-started/staff');

    await click('wizard-back');
    Array.from(discardDialog()!.querySelectorAll('button'))
      .find((b) => b.textContent?.trim() === 'Discard')!
      .click();
    await settle();
    expect(router.url).toBe('/getting-started/menu');
    expect(heading()).toBe('Your menu');
  });

  it('leaving step 1 with unsaved details asks first, and a clean Back just leaves', async () => {
    const dirty = await setup();
    await dirty.type('wizard-phone', '0917 000 0000');
    dirty.el.querySelector<HTMLButtonElement>('[data-testid="wizard-back"]')!.click();
    // The navigation waits on the question, so only let the guard run here instead of waiting for it to end.
    await new Promise((resolve) => setTimeout(resolve));
    dirty.harness.detectChanges();
    expect(dirty.discardDialog()?.textContent).toContain('Discard Changes?');
    expect(dirty.router.url).toBe('/getting-started/shop');

    Array.from(dirty.discardDialog()!.querySelectorAll('button'))
      .find((b) => b.textContent?.trim() === 'Discard')!
      .click();
    await dirty.settle();
    expect(dirty.router.url).toBe('/dashboard');
    TestBed.resetTestingModule();

    const clean = await setup();
    await clean.click('wizard-back');
    expect(clean.router.url).toBe('/dashboard');
  });

  it('"Do this later" completes the wizard and goes to the dashboard', async () => {
    const { router, onboarding, click } = await setup('/getting-started/menu');

    await click('wizard-skip-all');

    expect(onboarding.completeWizard).toHaveBeenCalled();
    expect(router.url).toBe('/dashboard');
  });
});
