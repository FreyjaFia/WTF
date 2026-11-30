import { Component, DestroyRef, inject, OnInit, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { AlertPreferenceService, AlertService } from '@core/services';
import { DeviceAlertsStatusComponent } from '@shared/components/device-alerts-status/device-alerts-status';
import { AppRoutes } from '@shared/constants/app-routes';
import { AlertGroupDto } from '@shared/models';

@Component({
  selector: 'app-alerts',
  imports: [DeviceAlertsStatusComponent, RouterLink],
  templateUrl: './alerts.html',
  host: { class: 'flex-1 min-h-0' },
})
export class AlertsComponent implements OnInit {
  private readonly service = inject(AlertPreferenceService);
  private readonly alertService = inject(AlertService);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly notificationsRoute = AppRoutes.Notifications;
  protected readonly groups = signal<AlertGroupDto[]>([]);
  protected readonly isLoading = signal(true);
  protected readonly loadFailed = signal(false);
  protected readonly savingKey = signal<string | null>(null);

  public ngOnInit(): void {
    this.load();
  }

  protected load(): void {
    this.isLoading.set(true);
    this.loadFailed.set(false);
    this.service
      .list()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (groups) => {
          this.groups.set(groups);
          this.isLoading.set(false);
        },
        error: () => {
          this.loadFailed.set(true);
          this.isLoading.set(false);
        },
      });
  }

  protected toggle(group: AlertGroupDto): void {
    if (!group.canMute || this.savingKey() !== null) {
      return;
    }

    const muted = !group.muted;
    this.savingKey.set(group.key);
    this.service
      .setMuted(group.key, muted)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (groups) => {
          this.groups.set(groups);
          this.savingKey.set(null);
        },
        error: (error: Error) => {
          this.savingKey.set(null);
          this.alertService.error(error.message);
        },
      });
  }
}
