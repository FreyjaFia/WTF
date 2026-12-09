import { Component, computed, inject, OnDestroy, OnInit, signal } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router } from '@angular/router';
import {
  AlertService,
  AuthLoadingService,
  AuthService,
  ModalStackService,
  OfflineOrderService,
} from '@core/services';
import { appVersion } from '@environments/version';
import { ConfirmDialogComponent } from '@shared/components/confirm-dialog/confirm-dialog';
import { ThemeSwitcherComponent } from '@shared/components/theme-switcher/theme-switcher';
import { AppRoutes } from '@shared/constants/app-routes';
import { LoginLockedError } from '@shared/models';
import { finalize, timeout } from 'rxjs/operators';

@Component({
  selector: 'app-login',
  imports: [ReactiveFormsModule, ConfirmDialogComponent, ThemeSwitcherComponent],
  templateUrl: './login.html',
})
export class Login implements OnInit, OnDestroy {
  private readonly router = inject(Router);
  private readonly auth = inject(AuthService);
  private readonly authLoading = inject(AuthLoadingService);
  private readonly alertService = inject(AlertService);
  private readonly offlineOrderService = inject(OfflineOrderService);
  private readonly modalStack = inject(ModalStackService);

  protected readonly loading = signal(false);
  protected readonly checkingSession = this.authLoading.checkingSession;
  protected showPassword = false;
  protected readonly showPendingSyncModal = signal(false);
  protected readonly pendingSyncCount = signal(0);
  protected readonly lockSecondsLeft = signal(0);
  protected readonly lockedAccount = signal(false);
  protected readonly isLocked = computed(() => this.lockSecondsLeft() > 0);
  protected readonly lockCountdown = computed(() => {
    const total = this.lockSecondsLeft();
    const minutes = Math.floor(total / 60);
    const seconds = total % 60;
    return `${minutes}:${String(seconds).padStart(2, '0')}`;
  });

  protected readonly currentYear = new Date().getFullYear();
  protected readonly appVersion = appVersion;
  protected readonly loginForm = new FormGroup({
    username: new FormControl('', Validators.required),
    password: new FormControl('', Validators.required),
  });

  private pendingSyncModalStackId: number | null = null;
  private pendingDefaultRoute: string = AppRoutes.OrdersEditor;
  private checkingPendingAfterLogin = false;
  private lockTimer: ReturnType<typeof setInterval> | null = null;

  public ngOnInit(): void {
    this.checkExistingSession();
  }

  public ngOnDestroy(): void {
    this.stopLockTimer();
    this.closePendingSyncModal();
  }

  private checkExistingSession(): void {
    // Check if token is already valid
    if (this.auth.isTokenValid()) {
      void this.routeAfterSuccessfulAuth();
      return;
    }

    // Check if we have a refresh token and try to refresh
    const refreshToken = this.auth.getRefreshToken();

    if (refreshToken) {
      this.authLoading.setCheckingSession(true);
      this.auth
        .refreshToken()
        .pipe(
          timeout(30000),
          finalize(() => this.authLoading.setCheckingSession(false)),
        )
        .subscribe({
          next: (ok) => {
            if (ok) {
              // Token refreshed successfully
              void this.routeAfterSuccessfulAuth();
            }
          },
          error: () => {
            // Refresh failed or expired, stay on login
          },
        });
    }
  }

  protected login(): void {
    if (this.loading() || this.checkingSession() || this.isLocked()) {
      return;
    }

    const { username, password } = this.loginForm.value;

    this.loading.set(true);

    this.auth
      .login(username!, password!)
      .pipe(
        timeout(30000),
        finalize(() => this.loading.set(false)),
      )
      .subscribe({
        next: (ok) => {
          if (ok) {
            void this.routeAfterSuccessfulAuth();
          } else {
            this.alertService.error('Login failed. Invalid response from server.');
          }
        },
        error: (err) => {
          if (err instanceof LoginLockedError) {
            this.startLockCountdown(err.retryAfterSeconds, err.accountLocked);
          } else if (err.name === 'TimeoutError') {
            this.alertService.error('Login request timed out. Please try again.');
          } else {
            this.alertService.error(err.message || 'Login failed. Please try again.');
          }
        },
      });
  }

  private startLockCountdown(seconds: number, accountLocked: boolean): void {
    this.stopLockTimer();
    this.lockedAccount.set(accountLocked);
    this.lockSecondsLeft.set(Math.max(1, Math.ceil(seconds)));
    this.lockTimer = setInterval(() => {
      const next = this.lockSecondsLeft() - 1;
      this.lockSecondsLeft.set(Math.max(0, next));

      if (next <= 0) {
        this.stopLockTimer();
      }
    }, 1000);
  }

  private stopLockTimer(): void {
    if (this.lockTimer !== null) {
      clearInterval(this.lockTimer);
      this.lockTimer = null;
    }
  }

  protected togglePasswordVisibility(): void {
    this.showPassword = !this.showPassword;
  }

  protected goToOrderList(): void {
    this.closePendingSyncModal();
    void this.router.navigateByUrl(AppRoutes.OrdersList, { replaceUrl: true });
  }

  protected dismissPendingSyncReminder(): void {
    const defaultRoute = this.pendingDefaultRoute;
    this.closePendingSyncModal();
    void this.router.navigateByUrl(defaultRoute, { replaceUrl: true });
  }

  private async routeAfterSuccessfulAuth(): Promise<void> {
    if (this.checkingPendingAfterLogin) {
      return;
    }

    this.checkingPendingAfterLogin = true;

    try {
      const defaultRoute = this.getPostLoginRoute();
      this.pendingDefaultRoute = defaultRoute;
      const pendingCount = await this.offlineOrderService.getPendingSyncCount();

      if (pendingCount > 0) {
        this.pendingSyncCount.set(pendingCount);
        this.openPendingSyncModal();
        return;
      }

      await this.router.navigateByUrl(defaultRoute, { replaceUrl: true });
    } finally {
      this.checkingPendingAfterLogin = false;
    }
  }

  private openPendingSyncModal(): void {
    this.showPendingSyncModal.set(true);

    if (this.pendingSyncModalStackId === null) {
      this.pendingSyncModalStackId = this.modalStack.push(() => this.dismissPendingSyncReminder());
    }
  }

  private closePendingSyncModal(): void {
    this.showPendingSyncModal.set(false);

    if (this.pendingSyncModalStackId !== null) {
      this.modalStack.remove(this.pendingSyncModalStackId);
      this.pendingSyncModalStackId = null;
    }
  }

  private getPostLoginRoute(): string {
    if (this.auth.canReadManagement()) {
      return AppRoutes.Dashboard;
    }

    if (this.auth.canWriteOrders()) {
      return AppRoutes.OrdersEditor;
    }

    if (this.auth.canReadOrders()) {
      return AppRoutes.OrdersList;
    }

    if (this.auth.canReadKitchen()) {
      return AppRoutes.Kitchen;
    }

    if (this.auth.canReadStockMovements()) {
      return AppRoutes.InventoryAttention;
    }

    if (this.auth.canReadItems()) {
      return AppRoutes.InventoryItems;
    }

    // A custom role can hold only Management permissions (for example expenses or customers).
    return this.auth.canOpenManagementMenu() ? AppRoutes.ManagementRoot : AppRoutes.OrdersList;
  }
}
