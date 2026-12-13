import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  OnInit,
  computed,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { NavigationEnd, Router, RouterLink } from '@angular/router';
import { HasUnsavedChanges } from '@core/guards/unsaved-changes.guard';
import { ServiceErrorMessages } from '@core/messages';
import {
  AlertService,
  BrandService,
  ModalStackService,
  OnboardingService,
  UserService,
} from '@core/services';
import { ConfirmDialogComponent } from '@shared/components/confirm-dialog/confirm-dialog';
import { IconComponent } from '@shared/components/icons/icon/icon';
import { SecretDialogComponent, SecretDialogData } from '@shared/components/secret-dialog/secret-dialog';
import { AppRoutes } from '@shared/constants/app-routes';
import { BrandDto, StarterMenuChoice, UserRoleEnum } from '@shared/models';
import { Observable, filter } from 'rxjs';
import { generateFirstPassword } from './generate-password';

export type WizardStepId = 'shop' | 'menu' | 'staff';

interface WizardStep {
  id: WizardStepId;
  title: string;
  intro: string;
}

export const WIZARD_STEPS: readonly WizardStep[] = [
  { id: 'shop', title: 'Your shop details', intro: 'Your phone and address go on receipts and the customer page.' },
  { id: 'menu', title: 'Your menu', intro: 'Start from a blank menu, or from a coffee shop starter you can change.' },
  { id: 'staff', title: 'Your first cashier', intro: 'Give your cashier their own sign-in, or do it later.' },
];

const LOGO_MAX_BYTES = 5 * 1024 * 1024;

@Component({
  selector: 'app-getting-started',
  imports: [ReactiveFormsModule, RouterLink, IconComponent, ConfirmDialogComponent, SecretDialogComponent],
  templateUrl: './getting-started.html',
  host: { class: 'flex h-full min-h-0 flex-col' },
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class GettingStartedComponent implements OnInit, HasUnsavedChanges {
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);
  private readonly fb = inject(FormBuilder);
  private readonly onboarding = inject(OnboardingService);
  private readonly brandService = inject(BrandService);
  private readonly userService = inject(UserService);
  private readonly alerts = inject(AlertService);
  private readonly modalStack = inject(ModalStackService);

  private readonly heading = viewChild<ElementRef<HTMLElement>>('stepHeading');
  private readonly addLaterButton = viewChild<ElementRef<HTMLButtonElement>>('addLaterButton');

  protected readonly steps = WIZARD_STEPS;
  protected readonly productsRoute = AppRoutes.ManagementProducts;
  protected readonly step = signal<WizardStepId>('shop');
  protected readonly stepIndex = computed(() => WIZARD_STEPS.findIndex((s) => s.id === this.step()));
  protected readonly current = computed(() => WIZARD_STEPS[this.stepIndex()]);
  protected readonly isLast = computed(() => this.stepIndex() === WIZARD_STEPS.length - 1);

  protected readonly state = this.onboarding.state;
  protected readonly brand = signal<BrandDto | null>(null);
  protected readonly logoUrl = signal<string | null>(null);
  protected readonly busy = signal(false);
  protected readonly uploadingLogo = signal(false);
  protected readonly loadError = signal<string | null>(null);
  protected readonly showDiscard = signal(false);
  protected readonly secret = signal<SecretDialogData | null>(null);
  protected readonly starterMenu = computed(() => this.state()?.starterMenu ?? 'none');
  protected readonly hiddenCount = computed(() => this.state()?.hiddenProductCount ?? 0);
  protected readonly preview = computed(() => this.state()?.starterPreview ?? null);

  protected readonly shopForm = this.fb.nonNullable.group({
    phone: ['', [Validators.maxLength(50)]],
    address: ['', [Validators.maxLength(300)]],
  });

  protected readonly staffForm = this.fb.nonNullable.group({
    firstName: ['', [Validators.required, Validators.maxLength(50)]],
    lastName: ['', [Validators.required, Validators.maxLength(50)]],
    username: ['', [Validators.required, Validators.maxLength(50)]],
  });

  private skipGuard = false;
  private modalStackId: number | null = null;
  private pendingDiscard: ((leave: boolean) => void) | null = null;

  public ngOnInit(): void {
    this.syncStepFromUrl();
    this.router.events
      .pipe(
        filter((event): event is NavigationEnd => event instanceof NavigationEnd),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe(() => this.syncStepFromUrl());

    this.brandService
      .getForEdit()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (brand) => this.applyBrand(brand),
        error: () => this.loadError.set(ServiceErrorMessages.Onboarding.LoadFailed),
      });

    this.onboarding
      .load()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({ error: () => this.loadError.set(ServiceErrorMessages.Onboarding.LoadFailed) });
  }

  public canDeactivate(): boolean | Promise<boolean> {
    if (this.skipGuard || !this.isStepDirty()) {
      return true;
    }

    return this.askDiscard();
  }

  protected async back(): Promise<void> {
    if (this.busy()) {
      return;
    }

    const index = this.stepIndex();

    if (index === 0) {
      // Leaving from the first step: the route guard asks about unsaved changes.
      await this.router.navigateByUrl(AppRoutes.Dashboard);
      return;
    }

    if (this.isStepDirty() && !(await this.askDiscard())) {
      return;
    }

    this.resetStep();
    this.goTo(WIZARD_STEPS[index - 1].id);
  }

  protected skip(): void {
    if (this.busy()) {
      return;
    }

    this.resetStep();

    switch (this.step()) {
      case 'shop':
        this.goTo('menu');
        break;
      case 'menu':
        this.run(this.onboarding.skipStep('menu'), () => this.goTo('staff'));
        break;
      case 'staff':
        this.run(this.onboarding.skipStep('staff'), () => this.finish());
        break;
    }
  }

  protected next(): void {
    if (this.busy()) {
      return;
    }

    switch (this.step()) {
      case 'shop':
        this.saveShopDetails();
        break;
      case 'menu':
        this.goTo('staff');
        break;
      case 'staff':
        this.saveStaffOrFinish();
        break;
    }
  }

  protected skipWizard(): void {
    if (this.busy()) {
      return;
    }

    this.resetStep();
    this.finish();
  }

  protected chooseMenu(choice: StarterMenuChoice): void {
    if (this.busy() || this.starterMenu() !== 'none') {
      return;
    }

    this.run(this.onboarding.chooseStarterMenu(choice), (dto) => {
      if (choice === 'coffee') {
        this.alerts.success(`${dto.hiddenProductCount} starter products added. They stay hidden until you publish.`);
      }
    });
  }

  protected publishMenu(): void {
    this.run(this.onboarding.publishMenu(), () => this.alerts.success('Your menu is published.'));
  }

  protected chooseLogo(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';

    if (!file || this.uploadingLogo()) {
      return;
    }

    if (file.size > LOGO_MAX_BYTES) {
      this.alerts.error('Pick a picture under 5 MB.');
      return;
    }

    this.uploadingLogo.set(true);
    this.brandService
      .uploadLogo(file)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (saved) => {
          this.uploadingLogo.set(false);
          this.logoUrl.set(saved.logoUrl);
          this.brand.update((current) => (current ? { ...current, logoUrl: saved.logoUrl } : current));
        },
        error: (err: unknown) => {
          this.uploadingLogo.set(false);
          this.alerts.error(OnboardingService.messageOf(err, ServiceErrorMessages.Onboarding.SaveFailed));
        },
      });
  }

  protected closeSecret(): void {
    this.secret.set(null);
    this.finish();
  }

  protected confirmDiscard(): void {
    this.closeDiscard(true);
  }

  protected cancelDiscard(): void {
    this.closeDiscard(false);
  }

  protected stepState(index: number): 'done' | 'current' | 'next' {
    const current = this.stepIndex();

    if (index < current) {
      return 'done';
    }

    return index === current ? 'current' : 'next';
  }

  private saveShopDetails(): void {
    const brand = this.brand();

    if (!this.shopForm.dirty || !brand) {
      this.goTo('menu');
      return;
    }

    if (this.shopForm.invalid) {
      this.shopForm.markAllAsTouched();
      return;
    }

    const { phone, address } = this.shopForm.getRawValue();
    const body: BrandDto = { ...brand, phone: phone.trim() || null, address: address.trim() || null };

    this.run(this.brandService.save(body), (saved: BrandDto) => {
      this.applyBrand(saved);
      this.onboarding.refresh();
      this.goTo('menu');
    });
  }

  private saveStaffOrFinish(): void {
    if (!this.staffForm.dirty) {
      this.finish();
      return;
    }

    if (this.staffForm.invalid) {
      this.staffForm.markAllAsTouched();
      return;
    }

    const value = this.staffForm.getRawValue();
    const password = generateFirstPassword();

    this.run(
      this.userService.createUser({
        firstName: value.firstName.trim(),
        lastName: value.lastName.trim(),
        username: value.username.trim(),
        password,
        roleId: UserRoleEnum.Cashier,
      }),
      (user) => {
        this.staffForm.reset();
        this.secret.set({
          title: `${user.firstName} can sign in now`,
          intro: `Give this to ${user.firstName} now. It is shown once. They can change it from My Profile.`,
          username: user.username,
          password,
          passwordLabel: 'First password',
        });
      },
    );
  }

  private finish(): void {
    this.busy.set(true);
    this.onboarding
      .completeWizard()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => this.leaveToDashboard(),
        error: () => {
          // The wizard must never trap the owner: leave anyway, the checklist on the dashboard still works.
          this.leaveToDashboard();
        },
      });
  }

  private leaveToDashboard(): void {
    this.busy.set(false);
    this.skipGuard = true;
    void this.router.navigateByUrl(AppRoutes.Dashboard);
  }

  private goTo(step: WizardStepId): void {
    void this.router.navigateByUrl(AppRoutes.GettingStartedStep(step));
  }

  private syncStepFromUrl(): void {
    const segment = this.router.url.split('?')[0].split('#')[0].split('/')[2] as WizardStepId | undefined;
    const next = WIZARD_STEPS.some((s) => s.id === segment) ? (segment as WizardStepId) : 'shop';
    const changed = next !== this.step();

    this.step.set(next);

    if (changed) {
      queueMicrotask(() => this.focusStep());
    }
  }

  private focusStep(): void {
    // The cashier step leads with "Add later", so nobody is pushed into creating an account.
    const target = this.step() === 'staff' ? this.addLaterButton() : this.heading();
    target?.nativeElement.focus();
  }

  private isStepDirty(): boolean {
    switch (this.step()) {
      case 'shop':
        return this.shopForm.dirty;
      case 'staff':
        return this.staffForm.dirty;
      default:
        return false;
    }
  }

  private resetStep(): void {
    if (this.step() === 'shop') {
      this.applyBrandToForm(this.brand());
    }

    if (this.step() === 'staff') {
      this.staffForm.reset();
    }
  }

  private applyBrand(brand: BrandDto): void {
    this.brand.set(brand);
    this.logoUrl.set(brand.logoUrl);
    this.applyBrandToForm(brand);
  }

  private applyBrandToForm(brand: BrandDto | null): void {
    this.shopForm.reset({ phone: brand?.phone ?? '', address: brand?.address ?? '' });
  }

  private askDiscard(): Promise<boolean> {
    this.showDiscard.set(true);
    this.modalStackId = this.modalStack.push(() => this.cancelDiscard());

    return new Promise((resolve) => {
      this.pendingDiscard = resolve;
    });
  }

  private closeDiscard(leave: boolean): void {
    if (this.modalStackId !== null) {
      this.modalStack.remove(this.modalStackId);
      this.modalStackId = null;
    }

    this.showDiscard.set(false);
    this.pendingDiscard?.(leave);
    this.pendingDiscard = null;
  }

  private run<T>(source: Observable<T>, onDone: (value: T) => void): void {
    this.busy.set(true);
    source.pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (value) => {
        this.busy.set(false);
        onDone(value);
      },
      error: (err: unknown) => {
        this.busy.set(false);
        this.alerts.error(OnboardingService.messageOf(err, ServiceErrorMessages.Onboarding.SaveFailed));
      },
    });
  }
}
