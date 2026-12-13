import { ChangeDetectionStrategy, Component, OnInit, inject, output, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { ServiceErrorMessages } from '@core/messages';
import { AlertService, OnboardingService } from '@core/services';
import { ConfirmDialogComponent } from '@shared/components/confirm-dialog/confirm-dialog';
import { IconComponent } from '@shared/components/icons/icon/icon';
import { AppRoutes } from '@shared/constants/app-routes';

// New Order with no products at all: tells an owner how to fill the menu and everyone else whom to ask.
@Component({
  selector: 'app-empty-menu-state',
  imports: [RouterLink, IconComponent, ConfirmDialogComponent],
  template: `
    <div class="flex flex-1 flex-col items-center justify-center gap-2 px-4 py-8 text-center" data-testid="empty-menu-state">
      <app-icon name="icon-coffee" [class]="'mb-1 h-12 w-12 text-gray-400'" />
      @if (onboarding.canUse()) {
        <p class="text-lg font-semibold text-gray-800">Your menu is empty.</p>
        <p class="max-w-sm text-sm text-gray-500">Add products or publish your starter menu.</p>
        <div class="mt-2 flex flex-wrap justify-center gap-2">
          @if (hiddenCount() > 0) {
            <button
              type="button"
              class="app-btn app-btn-primary app-btn-md min-h-11"
              data-testid="empty-menu-publish"
              [disabled]="publishing()"
              (click)="confirming.set(true)"
            >
              Publish menu
            </button>
            <a class="app-btn app-btn-secondary app-btn-md min-h-11" [routerLink]="productsRoute">Review prices</a>
          } @else {
            <a class="app-btn app-btn-primary app-btn-md min-h-11" data-testid="empty-menu-add" [routerLink]="newProductRoute">
              Add products
            </a>
          }
        </div>
      } @else {
        <p class="text-lg font-semibold text-gray-800">No products yet</p>
        <p class="max-w-sm text-sm text-gray-500">Ask your manager to publish the menu.</p>
      }
    </div>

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
        {{ hiddenCount() }} hidden products will show on New Order and the customer page. Check the example prices first.
      </app-confirm-dialog>
    }
  `,
  host: { class: 'flex flex-1 flex-col' },
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class EmptyMenuStateComponent implements OnInit {
  protected readonly onboarding = inject(OnboardingService);
  private readonly alerts = inject(AlertService);

  public readonly published = output<void>();

  protected readonly hiddenCount = this.onboarding.hiddenProductCount;
  protected readonly productsRoute = AppRoutes.ManagementProducts;
  protected readonly newProductRoute = AppRoutes.ManagementProductsNew;
  protected readonly confirming = signal(false);
  protected readonly publishing = signal(false);

  public ngOnInit(): void {
    this.onboarding.refresh();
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
