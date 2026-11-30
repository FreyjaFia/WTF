import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { DeviceAlertState, PushNotificationService } from '@core/services';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DeviceAlertsStatusComponent } from './device-alerts-status';

describe('DeviceAlertsStatusComponent', () => {
  const state = signal<DeviceAlertState>('on');
  const push = { deviceState: state, refreshDeviceState: vi.fn(), enableAlerts: vi.fn() };

  function render(next: DeviceAlertState): HTMLElement {
    state.set(next);
    const fixture = TestBed.createComponent(DeviceAlertsStatusComponent);
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  beforeEach(() => {
    push.refreshDeviceState.mockReset();
    push.enableAlerts.mockReset();
    TestBed.configureTestingModule({ providers: [{ provide: PushNotificationService, useValue: push }] });
  });

  it('says alerts are on, with no button', () => {
    const element = render('on');

    expect(element.textContent).toContain('Alerts on for this device');
    expect(element.querySelector('[data-testid="device-alerts-turn-on"]')).toBeNull();
    expect(push.refreshDeviceState).toHaveBeenCalled();
  });

  it('offers a tap to turn alerts on when they are off', () => {
    const element = render('off');

    (element.querySelector('[data-testid="device-alerts-turn-on"]') as HTMLButtonElement).click();

    expect(push.enableAlerts).toHaveBeenCalled();
  });

  it('explains a blocked device and one that cannot show alerts, without a button', () => {
    expect(render('blocked').textContent).toContain('blocked');
    expect(render('blocked').querySelector('button')).toBeNull();
    expect(render('unsupported').textContent).toContain('Android app');
  });
});
