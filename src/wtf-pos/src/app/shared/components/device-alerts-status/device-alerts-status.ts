import { Component, computed, inject, OnInit } from '@angular/core';
import { PushNotificationService } from '@core/services';

@Component({
  selector: 'app-device-alerts-status',
  templateUrl: './device-alerts-status.html',
})
export class DeviceAlertsStatusComponent implements OnInit {
  private readonly push = inject(PushNotificationService);

  protected readonly state = this.push.deviceState;
  protected readonly tone = computed(() => {
    switch (this.state()) {
      case 'on':
        return 'bg-emerald-50 text-emerald-800';
      case 'off':
        return 'bg-amber-50 text-amber-800';
      default:
        return 'bg-gray-100 text-gray-600';
    }
  });
  protected readonly label = computed(() => {
    switch (this.state()) {
      case 'on':
        return 'Alerts on for this device';
      case 'off':
        return 'Alerts off for this device';
      case 'blocked':
        return 'Alerts are blocked. Allow notifications for this app in your browser or phone settings.';
      default:
        return 'This device cannot show alerts. A kitchen tablet should use the Android app.';
    }
  });

  public ngOnInit(): void {
    void this.push.refreshDeviceState();
  }

  protected turnOn(): void {
    void this.push.enableAlerts();
  }
}
