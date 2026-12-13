import { of } from 'rxjs';
import { HttpErrorResponse } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { BACKGROUND_REQUEST } from '@core/interceptors/background-request';
import { environment } from '@environments/environment.development';
import { LoginDto, OnboardingDto } from '@shared/models';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { capture, setupHttpService } from '../../testing/service-testing';
import { AuthService } from './auth.service';
import { ConnectivityService } from './connectivity.service';
import { OnboardingService } from './onboarding.service';

const base = `${environment.apiUrl}/onboarding`;
const invites = `${environment.apiUrl}/public/onboarding/invites`;

const dto = (over: Partial<OnboardingDto> = {}): OnboardingDto => ({
  visible: true,
  wizardCompleted: false,
  dismissed: false,
  percent: 25,
  isComplete: false,
  starterMenu: 'none',
  hiddenProductCount: 0,
  starterPreview: { categoryCount: 4, productCount: 25, sampleNames: ['Kapeng Barako', 'Spanish Latte'] },
  steps: [],
  ...over,
});

function tokenFor(userId: string): string {
  const payload = btoa(JSON.stringify({ sub: userId, nameid: userId, exp: Math.floor(Date.now() / 1000) + 3600 }));
  return `h.${payload}.s`;
}

function setup(options: { ownerOrAdmin?: boolean; online?: boolean; url?: string } = {}) {
  const auth = { isOwnerOrAdmin: vi.fn(() => options.ownerOrAdmin ?? true), roles$: of([]) };
  const connectivity = { isOnline: vi.fn(() => options.online ?? true), checkNow: vi.fn() };
  const router = { url: options.url ?? '/dashboard', navigateByUrl: vi.fn().mockResolvedValue(true) };
  const ctx = setupHttpService(OnboardingService, [
    { provide: AuthService, useValue: auth },
    { provide: Router, useValue: router },
    { provide: ConnectivityService, useValue: connectivity },
  ]);

  return { ...ctx, auth, connectivity, router };
}

describe('OnboardingService', () => {
  beforeEach(() => {
    sessionStorage.clear();
    localStorage.clear();
  });

  afterEach(() => {
    sessionStorage.clear();
    localStorage.clear();
  });

  it('loads the shop progress and keeps it as state', () => {
    const { service, http } = setup();

    service.load().subscribe();
    http.expectOne(base).flush(dto({ hiddenProductCount: 25 }));

    expect(service.state()?.percent).toBe(25);
    expect(service.hiddenProductCount()).toBe(25);
  });

  it('ignores a slow read that was overtaken by a newer read or a change', () => {
    const { service, http } = setup();

    service.load().subscribe();
    const slow = http.expectOne(base);
    service.skipStep('staff').subscribe();
    http.expectOne(`${base}/steps/staff/skip`).flush(dto({ percent: 75 }));
    slow.flush(dto({ percent: 50 }));

    expect(service.state()?.percent).toBe(75);
  });

  it('posts each action on its own route and keeps the answer', () => {
    const { service, http } = setup();

    service.chooseStarterMenu('coffee').subscribe();
    const starter = http.expectOne(`${base}/starter-menu`);
    expect(starter.request.body).toEqual({ choice: 'coffee' });
    starter.flush(dto({ starterMenu: 'coffee', hiddenProductCount: 25 }));
    expect(service.state()?.starterMenu).toBe('coffee');

    service.publishMenu().subscribe();
    http.expectOne(`${base}/publish-menu`).flush(dto({ hiddenProductCount: 0 }));
    expect(service.hiddenProductCount()).toBe(0);

    service.skipStep('staff').subscribe();
    expect(http.expectOne(`${base}/steps/staff/skip`).request.method).toBe('POST');

    service.completeWizard().subscribe();
    expect(http.expectOne(`${base}/wizard-complete`).request.method).toBe('POST');

    service.dismiss().subscribe();
    expect(http.expectOne(`${base}/dismiss`).request.method).toBe('POST');

    service.restore().subscribe();
    expect(http.expectOne(`${base}/restore`).request.method).toBe('POST');
  });

  it('refreshes quietly for owners only, as a background request', () => {
    const cashier = setup({ ownerOrAdmin: false });
    cashier.service.refresh();
    cashier.http.expectNone(base);
    TestBed.resetTestingModule();

    const owner = setup();
    owner.service.refresh();
    const req = owner.http.expectOne(base);
    expect(req.request.context.get(BACKGROUND_REQUEST)).toBe(true);
    req.flush('down', { status: 500, statusText: 'Server Error' });
    expect(owner.service.loadFailed()).toBe(true);
  });

  it('reads and accepts an invite on the public routes', () => {
    const { service, http } = setup();

    service.getInvite('a/b').subscribe();
    expect(http.expectOne(`${invites}/a%2Fb`).request.method).toBe('GET');

    const result = capture<LoginDto>(service.acceptInvite('tok', 'bagongumaga12'));
    const accept = http.expectOne(`${invites}/tok/accept`);
    expect(accept.request.body).toEqual({ password: 'bagongumaga12' });
    accept.flush({ accessToken: 'a', refreshToken: 'r', expiresAt: '2027-01-01T00:00:00Z' });
    expect(result.value?.accessToken).toBe('a');
  });

  describe('first run', () => {
    it('opens the wizard once from the dashboard when it was not finished', async () => {
      localStorage.setItem('token', tokenFor('u1'));
      const { service, http, router } = setup();

      const opened = service.openWizardOnFirstRun();
      await Promise.resolve();
      http.expectOne(base).flush(dto());

      expect(await opened).toBe(true);
      expect(router.navigateByUrl).toHaveBeenCalledWith('/getting-started');

      expect(await service.openWizardOnFirstRun()).toBe(false);
      http.expectNone(base);
    });

    it('stays put when the wizard is done, the page is not the dashboard, or the call fails', async () => {
      localStorage.setItem('token', tokenFor('u1'));
      const done = setup();
      const first = done.service.openWizardOnFirstRun();
      await Promise.resolve();
      done.http.expectOne(base).flush(dto({ wizardCompleted: true }));
      expect(await first).toBe(false);
      TestBed.resetTestingModule();
      sessionStorage.clear();

      const elsewhere = setup({ url: '/orders/editor' });
      const second = elsewhere.service.openWizardOnFirstRun();
      await Promise.resolve();
      elsewhere.http.expectOne(base).flush(dto());
      expect(await second).toBe(false);
      expect(elsewhere.router.navigateByUrl).not.toHaveBeenCalled();
      TestBed.resetTestingModule();
      sessionStorage.clear();

      const failing = setup();
      const third = failing.service.openWizardOnFirstRun();
      await Promise.resolve();
      failing.http.expectOne(base).flush(null, { status: 403, statusText: 'Forbidden' });
      expect(await third).toBe(false);
    });

    it('does not even ask when signed out or not an owner', async () => {
      const signedOut = setup();
      expect(await signedOut.service.openWizardOnFirstRun()).toBe(false);
      TestBed.resetTestingModule();

      localStorage.setItem('token', tokenFor('u1'));
      const cashier = setup({ ownerOrAdmin: false });
      expect(await cashier.service.openWizardOnFirstRun()).toBe(false);
      cashier.http.expectNone(base);
    });
  });

  it('turns errors into plain messages', () => {
    const http400 = new HttpErrorResponse({ status: 400, error: { message: 'Use at least 12 characters.' } });
    const offline = new HttpErrorResponse({ status: 0 });

    expect(OnboardingService.messageOf(http400, 'x')).toBe('Use at least 12 characters.');
    expect(OnboardingService.messageOf(offline, 'x')).toContain('Unable to connect');
    expect(OnboardingService.messageOf(new Error('Username already exists.'), 'x')).toBe('Username already exists.');
    expect(OnboardingService.messageOf('weird', 'fallback')).toBe('fallback');
  });
});
