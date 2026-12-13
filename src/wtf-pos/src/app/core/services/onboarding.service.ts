import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Injectable, computed, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { Router } from '@angular/router';
import { backgroundRequest } from '@core/interceptors/background-request';
import { HttpErrorMessages } from '@core/messages';
import { environment } from '@environments/environment.development';
import { OnboardingStepKey } from '@shared/calculations/onboarding-rules';
import { AppRoutes } from '@shared/constants/app-routes';
import { InvitePageDto, LoginDto, OnboardingDto, StarterMenuChoice } from '@shared/models';
import { Observable, firstValueFrom, map, tap } from 'rxjs';
import { AuthService } from './auth.service';
import { ConnectivityService } from './connectivity.service';
import { extractHttpErrorMessage } from './http-error-message';
import { currentUserId } from './tenant-context';

const FIRST_RUN_CHECKED_KEY = 'wtf_onboarding_checked';

@Injectable({ providedIn: 'root' })
export class OnboardingService {
  private readonly http = inject(HttpClient);
  private readonly auth = inject(AuthService);
  private readonly connectivity = inject(ConnectivityService);
  private readonly router = inject(Router);
  private readonly baseUrl = `${environment.apiUrl}/onboarding`;
  private readonly inviteUrl = `${environment.apiUrl}/public/onboarding/invites`;

  private readonly _state = signal<OnboardingDto | null>(null);
  private readonly _loadFailed = signal(false);
  // A slow read that started before a newer read or change must not overwrite the newer state when it finally arrives.
  private latestRequest = 0;

  public readonly state = this._state.asReadonly();
  public readonly loadFailed = this._loadFailed.asReadonly();
  public readonly hiddenProductCount = computed(() => this._state()?.hiddenProductCount ?? 0);

  // Reactive: the roles can arrive after the first paint of a reloaded page.
  private readonly canUseSignal = toSignal(this.auth.roles$.pipe(map(() => this.auth.isOwnerOrAdmin())), {
    initialValue: false,
  });

  public canUse(): boolean {
    return this.canUseSignal();
  }

  public isOnline(): boolean {
    return this.connectivity.isOnline();
  }

  public load(background = false): Observable<OnboardingDto> {
    const request = ++this.latestRequest;

    return this.http.get<OnboardingDto>(this.baseUrl, background ? { context: backgroundRequest() } : {}).pipe(
      tap((dto) => {
        if (request === this.latestRequest) {
          this.apply(dto);
        }
      }),
    );
  }

  // Quiet refresh for cards and banners: nothing for other roles, errors leave the last state. It does not wait for the
  // connectivity check (which can still be running on first paint); a failed request is silent and marks the load as failed.
  public refresh(): void {
    if (!this.canUse()) {
      return;
    }

    this.load(true).subscribe({
      error: () => this._loadFailed.set(true),
    });
  }

  public chooseStarterMenu(choice: StarterMenuChoice): Observable<OnboardingDto> {
    return this.post('starter-menu', { choice });
  }

  public publishMenu(): Observable<OnboardingDto> {
    return this.post('publish-menu');
  }

  public skipStep(key: OnboardingStepKey): Observable<OnboardingDto> {
    return this.post(`steps/${encodeURIComponent(key)}/skip`);
  }

  public completeWizard(): Observable<OnboardingDto> {
    return this.post('wizard-complete');
  }

  public dismiss(): Observable<OnboardingDto> {
    return this.post('dismiss');
  }

  public restore(): Observable<OnboardingDto> {
    return this.post('restore');
  }

  public getInvite(token: string): Observable<InvitePageDto> {
    return this.http.get<InvitePageDto>(`${this.inviteUrl}/${encodeURIComponent(token)}`);
  }

  public acceptInvite(token: string, password: string): Observable<LoginDto> {
    return this.http.post<LoginDto>(`${this.inviteUrl}/${encodeURIComponent(token)}/accept`, { password });
  }

  // Runs once per person and browser session, after the shell has painted. Opens the wizard from the landing page when the
  // shop has not finished or skipped it. Silent on errors and offline, and never queued.
  public async openWizardOnFirstRun(): Promise<boolean> {
    const userId = currentUserId();

    if (!userId || !this.canUse() || this.alreadyChecked(userId)) {
      return false;
    }

    this.markChecked(userId);

    try {
      const dto = await firstValueFrom(this.load(true));

      if (!dto.visible || dto.wizardCompleted || !this.router.url.startsWith(AppRoutes.Dashboard)) {
        return false;
      }

      return await this.router.navigateByUrl(AppRoutes.GettingStarted);
    } catch {
      return false;
    }
  }

  public static messageOf(error: unknown, fallback: string): string {
    if (error instanceof HttpErrorResponse) {
      if (error.status === 0) {
        return HttpErrorMessages.NetworkUnavailable;
      }

      return extractHttpErrorMessage(error) ?? fallback;
    }

    // Services that already turned the response into a plain message (for example the users API) pass it through.
    if (error instanceof Error && error.message) {
      return error.message;
    }

    return fallback;
  }

  private post(path: string, body: unknown = {}): Observable<OnboardingDto> {
    return this.http.post<OnboardingDto>(`${this.baseUrl}/${path}`, body).pipe(
      tap((dto) => {
        this.latestRequest++;
        this.apply(dto);
      }),
    );
  }

  private apply(dto: OnboardingDto): void {
    this._state.set(dto);
    this._loadFailed.set(false);
  }

  private alreadyChecked(userId: string): boolean {
    try {
      return sessionStorage.getItem(FIRST_RUN_CHECKED_KEY) === userId;
    } catch {
      return false;
    }
  }

  private markChecked(userId: string): void {
    try {
      sessionStorage.setItem(FIRST_RUN_CHECKED_KEY, userId);
    } catch {
      // Storage can be blocked; the wizard then may open once more, which is harmless.
    }
  }
}
