import { ChangeDetectionStrategy, Component, OnInit, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { RouterLink } from '@angular/router';
import { ServiceErrorMessages } from '@core/messages';
import { AlertService, ConnectivityService, OnboardingService } from '@core/services';
import { currentUserId } from '@core/services/tenant-context';
import { IconComponent } from '@shared/components/icons/icon/icon';
import { AppRoutes } from '@shared/constants/app-routes';
import { ONBOARDING_STEPS, OnboardingStepInfo } from '@shared/constants/onboarding-steps';
import { OnboardingDto, OnboardingStepDto } from '@shared/models';
import { Observable } from 'rxjs';

export type GettingStartedCardMode = 'dashboard' | 'hub';

export type GettingStartedView = 'none' | 'offline' | 'progress' | 'all-set' | 'hidden';

interface StepRow {
  step: OnboardingStepDto;
  info: OnboardingStepInfo;
}

const ALL_SET_SEEN_KEY = 'wtf_onboarding_all_set_seen';

@Component({
  selector: 'app-getting-started-card',
  imports: [RouterLink, IconComponent],
  templateUrl: './getting-started-card.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class GettingStartedCardComponent implements OnInit {
  private readonly onboarding = inject(OnboardingService);
  private readonly connectivity = inject(ConnectivityService);
  private readonly alerts = inject(AlertService);

  public readonly mode = input<GettingStartedCardMode>('dashboard');

  protected readonly offlineMessage = ServiceErrorMessages.Onboarding.Offline;
  protected readonly wizardRoute = AppRoutes.GettingStarted;
  protected readonly busy = signal(false);
  protected readonly allSetSeen = signal(false);

  protected readonly state = this.onboarding.state;
  protected readonly rows = computed<StepRow[]>(() =>
    (this.state()?.steps ?? []).map((step) => ({ step, info: ONBOARDING_STEPS[step.key] })),
  );
  protected readonly requiredRows = computed(() => this.rows().filter((row) => row.step.required));
  protected readonly doneCount = computed(
    () => this.requiredRows().filter((row) => row.step.state !== 'todo').length,
  );
  protected readonly nextRow = computed(
    () => this.rows().find((row) => row.step.required && row.step.state === 'todo') ?? this.rows().find((row) => row.step.state === 'todo') ?? null,
  );
  protected readonly progressText = computed(
    () => `${this.doneCount()} of ${this.requiredRows().length} steps done`,
  );
  protected readonly view = computed<GettingStartedView>(() => this.pickView(this.state()));

  constructor() {
    effect(() => {
      if (this.onboarding.canUse()) {
        untracked(() => this.onboarding.refresh());
      }
    });


    // "You are all set" shows once: the next visit starts without it.
    effect(() => {
      if (this.view() === 'all-set') {
        this.markAllSetSeen();
      }
    });
  }

  public ngOnInit(): void {
    this.allSetSeen.set(this.readAllSetSeen());
  }

  protected hide(): void {
    this.run(this.onboarding.dismiss());
  }

  protected showAgain(): void {
    this.run(this.onboarding.restore());
  }

  protected finish(): void {
    this.allSetSeen.set(true);
  }

  protected stateLabel(row: StepRow): string {
    switch (row.step.state) {
      case 'done':
        return 'Done';
      case 'skipped':
        return 'Skipped';
      default:
        return row.step.required ? 'To do' : 'Optional';
    }
  }

  private pickView(dto: OnboardingDto | null): GettingStartedView {
    if (!this.onboarding.canUse()) {
      return 'none';
    }

    if (!this.connectivity.isOnline()) {
      // Once we know the shop is done (and not hidden), there is nothing to say offline either.
      return dto && !dto.visible && !dto.dismissed ? 'none' : 'offline';
    }

    if (!dto) {
      return 'none';
    }

    if (dto.dismissed) {
      return this.mode() === 'hub' ? 'hidden' : 'none';
    }

    if (dto.isComplete) {
      return dto.visible && !this.allSetSeen() ? 'all-set' : 'none';
    }

    return dto.visible ? 'progress' : 'none';
  }

  private run(source: Observable<OnboardingDto>): void {
    if (this.busy()) {
      return;
    }

    this.busy.set(true);
    source.subscribe({
      next: () => this.busy.set(false),
      error: (err: unknown) => {
        this.busy.set(false);
        this.alerts.error(OnboardingService.messageOf(err, ServiceErrorMessages.Onboarding.SaveFailed));
      },
    });
  }

  private readAllSetSeen(): boolean {
    try {
      return localStorage.getItem(ALL_SET_SEEN_KEY) === (currentUserId() ?? '');
    } catch {
      return false;
    }
  }

  private markAllSetSeen(): void {
    try {
      localStorage.setItem(ALL_SET_SEEN_KEY, currentUserId() ?? '');
    } catch {
      // Storage can be blocked; the API also stops showing the card once it is hidden.
    }
  }
}
