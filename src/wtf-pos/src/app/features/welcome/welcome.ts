import { DatePipe, Location } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  OnDestroy,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormControl, FormGroup, ReactiveFormsModule } from '@angular/forms';
import { Meta } from '@angular/platform-browser';
import { ActivatedRoute, Router } from '@angular/router';
import { ServiceErrorMessages } from '@core/messages';
import { AuthService, OnboardingService } from '@core/services';
import {
  OWNER_PASSWORD_MIN_LENGTH,
  PASSWORD_PROBLEM_LABELS,
  PasswordProblem,
  checkPassword,
} from '@shared/calculations/password-rules';
import { AppRoutes } from '@shared/constants/app-routes';
import { InvitePageDto } from '@shared/models';
import { catchError, firstValueFrom, map, of } from 'rxjs';

type WelcomeView = 'loading' | 'form' | 'dead' | 'offline';

interface RuleRow {
  problem: PasswordProblem;
  label: string;
  ok: boolean | null;
}

const ALWAYS_SHOWN_RULES: readonly PasswordProblem[] = ['too-short', 'same-as-username', 'contains-shop-name', 'too-common'];
const HEX_COLOUR = /^#[0-9a-fA-F]{6}$/;
const DEFAULT_ACCENT = '#6f4e37';
const REFERRER_META = 'name="referrer"';

@Component({
  selector: 'app-welcome',
  imports: [ReactiveFormsModule, DatePipe],
  templateUrl: './welcome.html',
  host: { class: 'block min-h-dvh bg-gray-50' },
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class WelcomeComponent implements OnInit, OnDestroy {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly location = inject(Location);
  private readonly meta = inject(Meta);
  private readonly destroyRef = inject(DestroyRef);
  private readonly onboarding = inject(OnboardingService);
  private readonly auth = inject(AuthService);

  protected readonly view = signal<WelcomeView>('loading');
  protected readonly invite = signal<InvitePageDto | null>(null);
  protected readonly showPassword = signal(false);
  protected readonly saving = signal(false);
  protected readonly serverError = signal<string | null>(null);
  protected readonly confirmError = signal<string | null>(null);
  protected readonly checkedPassword = signal<string | null>(null);
  protected readonly minLength = OWNER_PASSWORD_MIN_LENGTH;

  protected readonly form = new FormGroup({
    password: new FormControl('', { nonNullable: true }),
    confirm: new FormControl('', { nonNullable: true }),
  });

  protected readonly accent = computed(() => {
    const colour = this.invite()?.primaryColor ?? '';

    return HEX_COLOUR.test(colour) ? colour : DEFAULT_ACCENT;
  });
  protected readonly monogram = computed(() => (this.invite()?.shopName ?? '?').trim().charAt(0).toUpperCase() || '?');
  protected readonly rules = computed<RuleRow[]>(() => {
    const invite = this.invite();
    const checked = this.checkedPassword();
    const problems = checked === null ? [] : checkPassword(checked, invite?.username, invite?.shopName).problems;
    const shown: PasswordProblem[] = [...ALWAYS_SHOWN_RULES];

    if (problems.includes('too-long')) {
      shown.splice(1, 0, 'too-long');
    }

    return shown.map((problem) => ({
      problem,
      label: PASSWORD_PROBLEM_LABELS[problem],
      ok: checked === null ? null : !problems.includes(problem),
    }));
  });

  // Kept in memory only: never in storage, the address bar or a log.
  private token: string | null = null;

  public ngOnInit(): void {
    // The invite link must not leak to other sites through the Referer header.
    this.meta.updateTag({ name: 'referrer', content: 'no-referrer' });
    this.token = this.route.snapshot.paramMap.get('token');
    this.lookUp();
  }

  public ngOnDestroy(): void {
    this.meta.removeTag(REFERRER_META);
  }

  protected retry(): void {
    this.lookUp();
  }

  protected toggleShowPassword(): void {
    this.showPassword.update((shown) => !shown);
  }

  protected checkRules(): void {
    this.checkedPassword.set(this.form.controls.password.value);
  }

  protected async submit(): Promise<void> {
    const invite = this.invite();

    if (!invite || !this.token || this.saving()) {
      return;
    }

    const { password, confirm } = this.form.getRawValue();

    this.checkRules();
    this.serverError.set(null);
    this.confirmError.set(password === confirm ? null : 'The two passwords do not match.');

    if (!checkPassword(password, invite.username, invite.shopName).isOk || this.confirmError()) {
      return;
    }

    this.saving.set(true);

    try {
      const session = await firstValueFrom(this.onboarding.acceptInvite(this.token, password));
      const started = await firstValueFrom(this.auth.startSession(session));

      if (!started) {
        throw new Error(ServiceErrorMessages.Onboarding.AcceptFailed);
      }

      this.token = null;
      this.form.reset();
      await this.goToStart();
    } catch (err: unknown) {
      this.saving.set(false);

      if (err instanceof HttpErrorResponse && err.status === 404) {
        this.token = null;
        this.view.set('dead');
        return;
      }

      this.serverError.set(OnboardingService.messageOf(err, ServiceErrorMessages.Onboarding.AcceptFailed));
    }
  }

  private lookUp(): void {
    const token = this.token;

    if (!token) {
      this.view.set('dead');
      this.hideTokenFromAddressBar();
      return;
    }

    this.view.set('loading');
    this.onboarding
      .getInvite(token)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (invite) => {
          this.invite.set(invite);
          this.view.set('form');
          this.hideTokenFromAddressBar();
        },
        error: (err: unknown) => {
          const offline = err instanceof HttpErrorResponse && err.status === 0;

          this.view.set(offline ? 'offline' : 'dead');

          if (!offline) {
            this.token = null;
          }

          this.hideTokenFromAddressBar();
        },
      });
  }

  private hideTokenFromAddressBar(): void {
    this.location.replaceState(AppRoutes.Welcome);
  }

  private async goToStart(): Promise<void> {
    const target = await firstValueFrom(
      this.onboarding.load().pipe(
        map((dto) => (dto.visible && !dto.wizardCompleted ? AppRoutes.GettingStarted : AppRoutes.Dashboard)),
        catchError(() => of(AppRoutes.Dashboard)),
      ),
    );

    await this.router.navigateByUrl(target, { replaceUrl: true });
  }
}
