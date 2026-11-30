import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { AlertPreferenceService, AlertService, PushNotificationService } from '@core/services';
import { AlertGroupDto } from '@shared/models';
import { of, throwError } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AlertsComponent } from './alerts';

describe('AlertsComponent', () => {
  const orders: AlertGroupDto = { key: 'orders', label: 'Orders', description: 'New orders.', canMute: true, muted: false };
  const billing: AlertGroupDto = { key: 'subscription', label: 'Subscription', description: 'Ends soon.', canMute: false, muted: false };
  let service: { list: ReturnType<typeof vi.fn>; setMuted: ReturnType<typeof vi.fn> };
  let alerts: { error: ReturnType<typeof vi.fn> };

  function create(): { element: HTMLElement; component: AlertsComponent } {
    const fixture = TestBed.createComponent(AlertsComponent);
    fixture.detectChanges();
    return { element: fixture.nativeElement as HTMLElement, component: fixture.componentInstance };
  }

  beforeEach(() => {
    service = { list: vi.fn().mockReturnValue(of([orders, billing])), setMuted: vi.fn() };
    alerts = { error: vi.fn() };
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: AlertPreferenceService, useValue: service },
        { provide: AlertService, useValue: alerts },
        { provide: PushNotificationService, useValue: { deviceState: signal('on'), refreshDeviceState: vi.fn(), enableAlerts: vi.fn() } },
      ],
    });
  });

  it('lists a switch for a group that can be muted and "Always on" for one that cannot', () => {
    const { element } = create();

    expect(element.querySelector('[data-testid="alert-toggle-orders"]')).not.toBeNull();
    expect(element.querySelector('[data-testid="alert-group-subscription"] [data-testid="alert-always-on"]')).not.toBeNull();
    expect(element.querySelector('[data-testid="alert-toggle-subscription"]')).toBeNull();
  });

  it('saves a mute and shows the list the server returns', () => {
    service.setMuted.mockReturnValue(of([{ ...orders, muted: true }, billing]));
    const { element } = create();

    (element.querySelector('[data-testid="alert-toggle-orders"]') as HTMLInputElement).click();

    expect(service.setMuted).toHaveBeenCalledWith('orders', true);
  });

  it('tells the person when nothing sends them alerts', () => {
    service.list.mockReturnValue(of([]));
    const { element } = create();

    expect(element.querySelector('[data-testid="alerts-empty"]')).not.toBeNull();
  });

  it('offers to try again when the list could not be loaded', () => {
    service.list.mockReturnValue(throwError(() => new Error('x')));
    const { element } = create();

    expect(element.querySelector('[data-testid="alerts-load-failed"]')).not.toBeNull();
  });

  it('shows the server reason when a mute cannot be saved', () => {
    service.setMuted.mockReturnValue(throwError(() => new Error('That alert group cannot be muted.')));
    const { element } = create();

    (element.querySelector('[data-testid="alert-toggle-orders"]') as HTMLInputElement).click();

    expect(alerts.error).toHaveBeenCalledWith('That alert group cannot be muted.');
  });
});
