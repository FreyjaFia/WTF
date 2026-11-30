import { TestBed } from '@angular/core/testing';
import { environment } from '@environments/environment.development';
import { LeasePayload, SubscriptionDto } from '@shared/models/subscription.models';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setupHttpService } from '../../testing/service-testing';
import { announceSignedIn } from './local-data-events';
import { PlanStore } from './plan-store';
import { SubscriptionService } from './subscription.service';

function encode(payload: LeasePayload): string {
  const body = btoa(JSON.stringify(payload)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

  return `${body}.c2ln`;
}

describe('SubscriptionService', () => {
  const url = `${environment.apiUrl}/subscription`;
  const payload = (over: Partial<LeasePayload> = {}): LeasePayload => ({
    v: 1,
    tenantId: 't',
    issuedAt: '2026-11-01T00:00:00Z',
    periodEnd: '2026-12-01T00:00:00Z',
    graceDays: 7,
    accessUntil: '2026-12-08T00:00:00Z',
    maxAgeDays: 7,
    ...over,
  });
  const dto = (lease: LeasePayload | null, serverTime: string): SubscriptionDto => ({
    managed: lease !== null,
    planName: 'Pro',
    planCode: 'pro',
    features: [],
    warning: 'none',
    daysLeft: 0,
    periodEnd: lease?.periodEnd ?? null,
    accessUntil: lease?.accessUntil ?? null,
    graceDays: 7,
    serverTime,
    lease: lease ? encode(lease) : null,
    leaseMaxAgeDays: 7,
  });

  beforeEach(() => {
    localStorage.clear();
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    localStorage.clear();
  });

  it('loadPlan applies the plan and reports whether the server answered', async () => {
    vi.setSystemTime(new Date('2026-11-10T00:00:00Z'));
    const { service, http } = setupHttpService(SubscriptionService);
    const loaded = service.loadPlan();
    http.expectOne(url).flush({ ...dto(null, '2026-11-10T00:00:00Z'), managed: true, features: ['inventory'] });

    await expect(loaded).resolves.toBe(true);
    expect(TestBed.inject(PlanStore).hasFeature('promotions')).toBe(false);

    const failed = service.loadPlan();
    http.expectOne(url).flush('x', { status: 500, statusText: 'err' });

    await expect(failed).resolves.toBe(false);
  });

  it('keeps the user cap figures the API sends', async () => {
    vi.setSystemTime(new Date('2026-11-10T00:00:00Z'));
    const { service, http } = setupHttpService(SubscriptionService);
    service.refresh();
    http.expectOne(url).flush({ ...dto(null, '2026-11-10T00:00:00Z'), maxUsers: 3, activeUsers: 5, usersOverCap: 2 });
    await vi.advanceTimersByTimeAsync(0);

    expect(service.maxUsers()).toBe(3);
    expect(service.activeUsers()).toBe(5);
    expect(service.usersOverCap()).toBe(2);
  });

  it('is open when the shop has no subscription', async () => {
    vi.setSystemTime(new Date('2026-11-10T00:00:00Z'));
    const { service, http } = setupHttpService(SubscriptionService);
    service.refresh();
    http.expectOne(url).flush(dto(null, '2026-11-10T00:00:00Z'));
    await vi.advanceTimersByTimeAsync(0);

    expect(service.access()).toBe('ok');
    expect(service.warning()).toBe('none');
  });

  it('warns in the last days of the period', async () => {
    vi.setSystemTime(new Date('2026-11-29T00:00:00Z'));
    const { service, http } = setupHttpService(SubscriptionService);
    service.refresh();
    http.expectOne(url).flush(dto(payload({ issuedAt: '2026-11-29T00:00:00Z' }), '2026-11-29T00:00:00Z'));
    await vi.advanceTimersByTimeAsync(0);

    expect(service.warning()).toBe('lastDays');
    expect(service.daysLeft()).toBe(2);
    expect(service.access()).toBe('ok');
  });

  it('locks after the grace period', async () => {
    vi.setSystemTime(new Date('2026-12-09T00:00:00Z'));
    const { service, http } = setupHttpService(SubscriptionService);
    service.refresh();
    http.expectOne(url).flush(dto(payload({ issuedAt: '2026-12-09T00:00:00Z' }), '2026-12-09T00:00:00Z'));
    await vi.advanceTimersByTimeAsync(0);

    expect(service.access()).toBe('locked');
  });

  it('asks for a connection when the lease is too old', async () => {
    vi.setSystemTime(new Date('2026-11-20T00:00:00Z'));
    const { service, http } = setupHttpService(SubscriptionService);
    service.refresh();
    http.expectOne(url).flush(dto(payload(), '2026-11-20T00:00:00Z'));
    await vi.advanceTimersByTimeAsync(0);

    expect(service.access()).toBe('needsOnline');
  });

  it('does not let a device clock set back undo the last time seen', async () => {
    vi.setSystemTime(new Date('2026-12-09T00:00:00Z'));
    const first = setupHttpService(SubscriptionService);
    first.service.refresh();
    first.http.expectOne(url).flush(dto(payload({ issuedAt: '2026-12-09T00:00:00Z' }), '2026-12-09T00:00:00Z'));
    await vi.advanceTimersByTimeAsync(0);

    TestBed.resetTestingModule();
    vi.setSystemTime(new Date('2026-11-01T00:00:00Z'));
    const { service } = setupHttpService(SubscriptionService);
    await vi.advanceTimersByTimeAsync(0);

    expect(service.access()).toBe('locked');
  });

  it('forgets a lease that is not valid', async () => {
    localStorage.setItem(SubscriptionService.STORAGE_KEY, JSON.stringify({ lease: 'garbage' }));
    const { service } = setupHttpService(SubscriptionService);
    await vi.advanceTimersByTimeAsync(0);

    expect(service.leasePayload()).toBeNull();
    expect(localStorage.getItem(SubscriptionService.STORAGE_KEY)).toBeNull();
  });

  it('accepts a lease with no signature while the app has no public key', async () => {
    vi.setSystemTime(new Date('2026-11-10T00:00:00Z'));
    const { service, http } = setupHttpService(SubscriptionService);
    const unsigned = dto(payload(), '2026-11-10T00:00:00Z');
    unsigned.lease = unsigned.lease!.split('.')[0] + '.';
    service.refresh();
    http.expectOne(url).flush(unsigned);
    await vi.advanceTimersByTimeAsync(0);

    expect(service.leasePayload()?.periodEnd).toBe('2026-12-01T00:00:00Z');
  });

  it('refreshes once a day, not every few minutes', async () => {
    vi.setSystemTime(new Date('2026-11-10T01:00:00Z'));
    const { service, http } = setupHttpService(SubscriptionService);
    service.start();
    http.expectOne(url).flush(dto(null, '2026-11-10T01:00:00Z'));
    await vi.advanceTimersByTimeAsync(60 * 60 * 1000);
    http.expectNone(url);

    await vi.advanceTimersByTimeAsync(24 * 60 * 60 * 1000);
    const requests = http.match(url);
    expect(requests.length).toBeGreaterThan(0);
    requests[requests.length - 1].flush(dto(null, '2026-11-11T02:00:00Z'));
    service.ngOnDestroy();
  });

  it('retries a failed refresh on the next tick and ignores parallel duplicates', async () => {
    vi.setSystemTime(new Date('2026-11-10T01:00:00Z'));
    const { service, http } = setupHttpService(SubscriptionService);
    service.start();
    service.refresh();
    http.expectOne(url).flush('x', { status: 500, statusText: 'err' });

    await vi.advanceTimersByTimeAsync(60 * 1000);
    http.expectOne(url).flush(dto(null, '2026-11-10T01:01:00Z'));

    await vi.advanceTimersByTimeAsync(60 * 60 * 1000);
    http.expectNone(url);
    service.ngOnDestroy();
  });

  describe('an old saved lease', () => {
    const seedOldLease = (): void => {
      localStorage.setItem(SubscriptionService.STORAGE_KEY, JSON.stringify({ lease: encode(payload()) }));
    };

    it('does not ask for a connection while the first check with the server is running', async () => {
      vi.setSystemTime(new Date('2026-11-20T00:00:00Z'));
      seedOldLease();
      const { service, http } = setupHttpService(SubscriptionService);
      await vi.advanceTimersByTimeAsync(0);
      service.refresh();

      expect(service.access()).toBe('ok');

      http.expectOne(url).flush(dto(payload({ issuedAt: '2026-11-20T00:00:00Z' }), '2026-11-20T00:00:00Z'));
      await vi.advanceTimersByTimeAsync(0);

      expect(service.access()).toBe('ok');
    });

    it('asks for a connection when the check with the server fails', async () => {
      vi.setSystemTime(new Date('2026-11-20T00:00:00Z'));
      seedOldLease();
      const { service, http } = setupHttpService(SubscriptionService);
      await vi.advanceTimersByTimeAsync(0);
      service.refresh();
      http.expectOne(url).error(new ProgressEvent('error'));
      await vi.advanceTimersByTimeAsync(0);

      expect(service.access()).toBe('needsOnline');
    });

    it('asks for a connection when the server does not answer in time', async () => {
      vi.setSystemTime(new Date('2026-11-20T00:00:00Z'));
      seedOldLease();
      const { service, http } = setupHttpService(SubscriptionService);
      await vi.advanceTimersByTimeAsync(0);
      service.refresh();
      http.expectOne(url);
      await vi.advanceTimersByTimeAsync(9000);

      expect(service.access()).toBe('needsOnline');
    });

    it('checks again as soon as someone signs in', async () => {
      vi.setSystemTime(new Date('2026-11-20T00:00:00Z'));
      seedOldLease();
      const { http } = setupHttpService(SubscriptionService);
      await vi.advanceTimersByTimeAsync(0);
      announceSignedIn();

      http.expectOne(url).flush(dto(payload({ issuedAt: '2026-11-20T00:00:00Z' }), '2026-11-20T00:00:00Z'));
    });
  });
});
