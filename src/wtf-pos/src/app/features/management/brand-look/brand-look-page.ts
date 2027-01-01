import { Component, computed, DestroyRef, inject, OnDestroy, OnInit, signal } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { AlertService, AuthService, BrandService, ModalStackService, PlanStore, ThemeService } from '@core/services';
import { BrandCssVariables, brandCssVariables } from '@core/theme';
import { checkColor, ColorCheck } from '@shared/calculations/brand-colors';
import { BrandLogoComponent } from '@shared/components/brand-logo/brand-logo';
import { ConfirmDialogComponent } from '@shared/components/confirm-dialog/confirm-dialog';
import { IconComponent } from '@shared/components/icons/icon/icon';
import { AppRoutes } from '@shared/constants/app-routes';
import { BrandDto } from '@shared/models/subscription.models';
import { startWith } from 'rxjs';

interface Swatch {
  name: string;
  hex: string;
}

interface StyleChoice {
  id: 'light' | 'cafe';
  label: string;
  accent: string;
  accentName: string;
}

const SWATCHES: readonly Swatch[] = [
  { name: 'Black', hex: '#000000' },
  { name: 'Green', hex: '#047857' },
  { name: 'Terracotta', hex: '#b4532a' },
  { name: 'Teal', hex: '#0f766e' },
  { name: 'Indigo', hex: '#3730a3' },
  { name: 'Blue', hex: '#1d4ed8' },
  { name: 'Violet', hex: '#6d28d9' },
  { name: 'Rose', hex: '#be123c' },
  { name: 'Orange', hex: '#c2410c' },
  { name: 'Amber', hex: '#b45309' },
  { name: 'Slate', hex: '#334155' },
  { name: 'Forest', hex: '#166534' },
  { name: 'Plum', hex: '#86198f' },
];

const STYLES: readonly StyleChoice[] = [
  { id: 'light', label: 'Default', accent: '#000000', accentName: 'black' },
  { id: 'cafe', label: 'Cafe', accent: '#b4532a', accentName: 'terracotta' },
];

@Component({
  selector: 'app-brand-look-page',
  imports: [ReactiveFormsModule, RouterLink, IconComponent, BrandLogoComponent, ConfirmDialogComponent],
  templateUrl: './brand-look-page.html',
})
export class BrandLookPageComponent implements OnInit, OnDestroy {
  protected readonly shopRoute = AppRoutes.ManagementShop;
  protected readonly planRoute = AppRoutes.ManagementShopPlan;
  protected readonly swatches = SWATCHES;
  protected readonly styles = STYLES;

  private readonly destroyRef = inject(DestroyRef);
  private readonly brandService = inject(BrandService);
  private readonly alertService = inject(AlertService);
  private readonly modalStack = inject(ModalStackService);
  private readonly planStore = inject(PlanStore);
  private readonly auth = inject(AuthService);
  private readonly themeService = inject(ThemeService);

  protected readonly isLoading = signal(true);
  protected readonly isSaving = signal(false);
  protected readonly showDiscardModal = signal(false);
  protected readonly showResetModal = signal(false);
  protected readonly tryingOn = this.brandService.tryingOn;
  protected readonly inPlan = computed(() => this.planStore.hasFeature('branding'));
  protected readonly planNames = computed(() => this.planStore.plansHaving('branding').join(' and '));
  protected readonly canUpgrade = computed(() => this.auth.canManageSubscription());
  protected readonly shopName = this.brandService.shopName;
  protected readonly whiteLabel = signal(false);

  protected readonly form = new FormGroup({
    primaryColor: new FormControl('', { nonNullable: true }),
    themeBase: new FormControl<'light' | 'cafe'>('light', { nonNullable: true }),
    loginHeadline: new FormControl('', { nonNullable: true, validators: [Validators.maxLength(120)] }),
    footerText: new FormControl('', { nonNullable: true, validators: [Validators.maxLength(200)] }),
  });

  private readonly value = toSignal(this.form.valueChanges.pipe(startWith(this.form.getRawValue())), {
    initialValue: this.form.getRawValue(),
  });

  protected readonly typed = computed(() => this.value().primaryColor?.trim().toLowerCase() ?? '');
  protected readonly hasCustomColor = computed(() => this.typed() !== '');
  protected readonly check = computed<ColorCheck | null>(() => (this.hasCustomColor() ? checkColor(this.typed()) : null));
  protected readonly colorIsValid = computed(() => !this.hasCustomColor() || this.check()?.isValid === true);
  protected readonly styleChoice = computed(() => STYLES.find((s) => s.id === this.themeService.current().id) ?? STYLES[0]);

  protected readonly previewVariables = computed<BrandCssVariables>(() => {
    const custom = this.hasCustomColor() && this.check()?.isValid ? this.typed() : this.styleChoice().accent;
    return brandCssVariables(custom, null);
  });

  protected readonly pickerValue = computed(() => (this.check()?.isValid ? this.typed() : this.styleChoice().accent));

  protected readonly currentlyUsing = computed(() => {
    const saved = this.savedColor();
    return saved ? `Custom ${saved}` : `Default ${this.styleChoice().accentName}`;
  });

  protected readonly changes = computed<string[]>(() => {
    if (!this.hasCustomColor() || !this.check()?.isValid) {
      return [];
    }

    return [
      'Buttons and main actions',
      'The active menu item, tabs and the sidebar highlight',
      'Links, focus rings and checked boxes',
      'Selected rows and chips',
      'The login page headline, and the logo box when there is no logo',
      ...(this.styleChoice().id === 'cafe' ? ['The striped awning edge in the Cafe style'] : []),
    ];
  });

  protected readonly canSave = computed(() => {
    // Reading the value makes this run again on every edit: form.valid and form.dirty are plain getters, not signals.
    this.value();
    return this.form.valid && this.colorIsValid() && !this.isSaving() && this.form.dirty;
  });

  protected readonly savedColor = signal<string | null>(null);
  private current: BrandDto | null = null;
  private skipGuard = false;
  private pendingDeactivateResolve: ((value: boolean) => void) | null = null;
  private modalStackId: number | null = null;

  public ngOnInit(): void {
    this.brandService.getForEdit().pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (brand) => {
        this.adopt(brand);
        this.isLoading.set(false);
      },
      error: () => {
        this.alertService.error('The brand look could not be loaded.');
        this.isLoading.set(false);
      },
    });
  }

  public ngOnDestroy(): void {
    this.brandService.stopTryOnApp();
  }

  public canDeactivate(): boolean | Promise<boolean> {
    if (this.skipGuard || !this.form.dirty) {
      return true;
    }

    this.showDiscardModal.set(true);
    this.modalStackId = this.modalStack.push(() => this.cancelDiscard());
    return new Promise((resolve) => {
      this.pendingDeactivateResolve = resolve;
    });
  }

  protected pick(hex: string): void {
    this.form.controls.primaryColor.setValue(hex);
    this.form.controls.primaryColor.markAsDirty();
  }

  protected pickFromPicker(event: Event): void {
    this.pick((event.target as HTMLInputElement).value);
  }

  protected useSuggestion(): void {
    const suggestion = this.check()?.suggestion;
    if (suggestion) {
      this.pick(suggestion);
      document.getElementById('look-primaryColor')?.focus();
    }
  }

  protected chooseStyle(id: 'light' | 'cafe'): void {
    this.form.controls.themeBase.setValue(id);
    this.form.controls.themeBase.markAsDirty();
  }

  protected isSelected(hex: string): boolean {
    return this.typed() === hex;
  }

  protected tryOnApp(): void {
    if (this.hasCustomColor() && this.check()?.isValid) {
      this.brandService.tryOnApp(brandCssVariables(this.typed(), null));
    }
  }

  protected stopTryOnApp(): void {
    this.brandService.stopTryOnApp();
  }

  protected discardEdits(): void {
    if (this.current) {
      this.adopt(this.current);
    }

    this.brandService.stopTryOnApp();
  }

  protected askReset(): void {
    this.showResetModal.set(true);
  }

  protected cancelReset(): void {
    this.showResetModal.set(false);
  }

  protected confirmReset(): void {
    this.showResetModal.set(false);
    this.form.controls.primaryColor.setValue('');
    this.form.controls.primaryColor.markAsDirty();
    this.save();
  }

  protected save(): void {
    if (!this.canSave() || !this.current) {
      this.form.markAllAsTouched();
      return;
    }

    const value = this.form.getRawValue();
    const body = {
      primaryColor: value.primaryColor.trim() === '' ? null : value.primaryColor.trim().toLowerCase(),
      themeBase: value.themeBase,
      loginHeadline: value.loginHeadline.trim() || null,
      footerText: value.footerText.trim() || null,
    };

    this.isSaving.set(true);
    this.brandService.stopTryOnApp();
    this.brandService.saveLook(body).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (saved) => {
        this.adopt(saved);
        this.isSaving.set(false);
        this.alertService.success('Brand look saved.');
      },
      error: (err: unknown) => {
        this.isSaving.set(false);
        const message = (err as { error?: { message?: string } })?.error?.message;
        this.alertService.error(message ?? 'The brand look could not be saved.');
      },
    });
  }

  protected cancelDiscard(): void {
    this.removeFromStack();
    this.showDiscardModal.set(false);
    this.pendingDeactivateResolve?.(false);
    this.pendingDeactivateResolve = null;
  }

  protected confirmDiscard(): void {
    this.removeFromStack();
    this.showDiscardModal.set(false);
    this.pendingDeactivateResolve?.(true);
    this.pendingDeactivateResolve = null;
  }

  private adopt(brand: BrandDto): void {
    this.current = brand;
    this.savedColor.set(brand.primaryColor);
    this.whiteLabel.set(brand.showPoweredBy === false);
    this.form.reset({
      primaryColor: brand.primaryColor ?? '',
      themeBase: brand.themeBase === 'cafe' ? 'cafe' : 'light',
      loginHeadline: brand.loginHeadline ?? '',
      footerText: brand.footerText ?? '',
    });
  }

  private removeFromStack(): void {
    if (this.modalStackId !== null) {
      this.modalStack.remove(this.modalStackId);
      this.modalStackId = null;
    }
  }
}
