import { ChangeDetectionStrategy, Component, computed, effect, inject, output, signal, untracked } from '@angular/core';
import { ServiceErrorMessages } from '@core/messages';
import { AlertService, OnboardingService } from '@core/services';
import { ConfirmDialogComponent } from '@shared/components/confirm-dialog/confirm-dialog';
import { IconComponent } from '@shared/components/icons/icon/icon';

// Above the Products list while starter products wait for Publish menu (Owner and Admin only).
@Component({
  selector: 'app-starter-menu-banner',
  imports: [IconComponent, ConfirmDialogComponent],
  template: `
    @if (visible()) {
      <div
        class="mb-3 flex flex-col gap-3 rounded-xl bg-amber-50 p-3 ring-1 ring-amber-200 sm:flex-row sm:items-center sm:p-4"
        role="status"
        data-testid="starter-menu-banner"
      >
        <app-icon name="icon-info" [class]="'hidden h-5 w-5 shrink-0 text-amber-700 sm:block'" />
        <p class="flex-1 text-sm text-amber-900">
          {{ count() }} {{ count() === 1 ? 'product is' : 'products are' }} hidden until you publish your menu.
        </p>
        <div class="flex flex-wrap gap-2">
          <button
            type="button"
            class="app-btn app-btn-secondary app-btn-sm min-h-11 sm:min-h-0"
            data-testid="starter-menu-review"
            (click)="review.emit()"
          >
            Review prices
          </button>
          <button
            type="button"
            class="app-btn app-btn-primary app-btn-sm min-h-11 sm:min-h-0"
            data-testid="starter-menu-publish"
            [disabled]="publishing()"
            (click)="confirming.set(true)"
          >
            Publish menu
          </button>
        </div>
      </div>
    }

    @if (confirming()) {
      <app-confirm-dialog
        variant="success"
        icon="icon-coffee"
        heading="Publish menu?"
        confirmLabel="Publish menu"
        busyLabel="Publishing..."
        [isBusy]="publishing()"
        (confirmed)="publish()"
        (cancelled)="confirming.set(false)"
      >
        {{ count() }} hidden {{ count() === 1 ? 'product' : 'products' }} will show on New Order and the customer page.
        Check the example prices first.
      </app-confirm-dialog>
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class StarterMenuBannerComponent {
  private readonly onboarding = inject(OnboardingService);
  private readonly alerts = inject(AlertService);

  public readonly review = output<void>();
  public readonly published = output<void>();

  protected readonly count = this.onboarding.hiddenProductCount;
  protected readonly confirming = signal(false);
  protected readonly publishing = signal(false);
  protected readonly visible = computed(() => this.onboarding.canUse() && this.count() > 0);

  constructor() {
    effect(() => {
      if (this.onboarding.canUse()) {
        untracked(() => this.onboarding.refresh());
      }
    });
  }

  protected publish(): void {
    if (this.publishing()) {
      return;
    }

    this.publishing.set(true);
    this.onboarding.publishMenu().subscribe({
      next: () => {
        this.publishing.set(false);
        this.confirming.set(false);
        this.alerts.success('Your menu is published.');
        this.published.emit();
      },
      error: (err: unknown) => {
        this.publishing.set(false);
        this.alerts.error(OnboardingService.messageOf(err, ServiceErrorMessages.Onboarding.PublishFailed));
      },
    });
  }
}
