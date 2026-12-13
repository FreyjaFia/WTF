import { CommonModule } from '@angular/common';
import { Component, computed, effect, inject, OnInit, signal, untracked, ViewChild } from '@angular/core';
import { FormArray, FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { AlertService, AuthService, InventoryService, ModalStackService } from '@core/services';
import { BranchService } from '@core/services/branch.service';
import { stockedAtSummary } from '@shared/calculations';
import {
  BranchPickerComponent,
  BranchPickerMode,
  BranchPickerRow,
  IconComponent,
  PageTitleComponent,
  PriceHistoryDrawerComponent,
  ProductItemLinksSelectorComponent,
} from '@shared/components';
import { ConfirmDialogComponent } from '@shared/components/confirm-dialog/confirm-dialog';
import { AppRoutes } from '@shared/constants/app-routes';
import {
  getInventoryUnitAbbreviation,
  INVENTORY_UNIT_OPTIONS,
} from '@shared/constants/inventory-units';
import {
  AlertRecipientDto,
  ItemAlertRecipientsDto,
  ItemDto,
  ItemPriceHistoryDto,
  ProductItemLinkDto,
} from '@shared/models';

@Component({
  selector: 'app-item-editor',
  imports: [
    CommonModule,
    ReactiveFormsModule,
    BranchPickerComponent,
    IconComponent,
    PageTitleComponent,
    PriceHistoryDrawerComponent,
    ProductItemLinksSelectorComponent,
    ConfirmDialogComponent,
  ],
  templateUrl: './item-editor.html',
  host: { class: 'block h-full' },
})
export class ItemEditorComponent implements OnInit {
  private readonly inventoryService = inject(InventoryService);
  private readonly alertService = inject(AlertService);
  private readonly authService = inject(AuthService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly modalStack = inject(ModalStackService);
  private readonly branchService = inject(BranchService);

  @ViewChild(ProductItemLinksSelectorComponent)
  private readonly productItemLinksSelector!: ProductItemLinksSelectorComponent;

  protected readonly canReadCosts = signal(this.authService.canReadInventoryCosts());
  protected readonly isEditMode = signal(false);
  protected readonly isLoading = signal(false);
  protected readonly isSaving = signal(false);
  protected readonly itemName = signal('');
  protected readonly lastUpdatedAt = signal<string | null>(null);
  protected readonly isHistoryOpen = signal(false);
  protected readonly alertCandidates = signal<AlertRecipientDto[]>([]);
  protected readonly alertDefault = signal('');
  protected readonly isSavingRecipients = signal(false);

  protected readonly recipientForm = new FormGroup({
    mode: new FormControl<'default' | 'chosen'>('default', { nonNullable: true }),
    people: new FormArray<FormControl<boolean>>([]),
  });
  protected readonly priceHistory = signal<ItemPriceHistoryDto[]>([]);
  protected readonly productLinks = signal<ProductItemLinkDto[]>([]);
  protected readonly linkedProducts = computed(() =>
    this.productLinks().filter((link) => link.isActive),
  );
  protected readonly savedUnitName = signal('');
  private readonly savedQuantity = signal(0);
  protected readonly savedUnitAbbreviation = computed(() =>
    getInventoryUnitAbbreviation(this.savedUnitName()),
  );
  protected readonly unitOptions = INVENTORY_UNIT_OPTIONS;
  protected readonly showDiscardModal = signal(false);

  protected readonly stockedRows = signal<BranchPickerRow[]>([]);
  protected readonly stockedMode = signal<BranchPickerMode>('all');
  protected readonly stockedSelected = signal<ReadonlySet<string>>(new Set());
  protected readonly stockedHolding = signal<Record<string, number>>({});
  private readonly stockedOriginal = signal<ReadonlySet<string>>(new Set());
  private readonly stockedItemId = signal<string | null>(null);
  private stockedLoadedFor: string | null = null;
  // The shop's branches can arrive after the item does, so the rows load as soon as both are known.
  private readonly loadStockedWhenBranchesKnown = effect(() => {
    const itemId = this.stockedItemId();
    if (itemId && this.branchService.isMultiBranch()) {
      untracked(() => this.fetchStockedAt(itemId));
    }
  });
  protected readonly showStockedAt = computed(
    () => this.isEditMode() && this.branchService.isMultiBranch() && this.stockedRows().length > 1,
  );
  protected readonly stockedDirty = computed(() => {
    const original = this.stockedOriginal();
    const current = this.stockedSelected();
    return original.size !== current.size || [...current].some((id) => !original.has(id));
  });
  protected readonly stockedEmpty = computed(() => this.showStockedAt() && this.stockedSelected().size === 0);
  protected readonly stockedSummary = computed(() => {
    const rows = this.stockedRows();
    const codes = rows.filter((row) => this.stockedSelected().has(row.branchId)).map((row) => row.code);
    return codes.length === 0 ? '' : `Stocked at: ${stockedAtSummary(codes, rows.length)}.`;
  });

  protected readonly inventoryForm = new FormGroup({
    name: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, Validators.maxLength(100)],
    }),
    sku: new FormControl('', {
      nonNullable: true,
      validators: [Validators.maxLength(50)],
    }),
    barcode: new FormControl('', {
      nonNullable: true,
      validators: [Validators.maxLength(100)],
    }),
    unitName: new FormControl('piece', {
      nonNullable: true,
      validators: [Validators.required, Validators.maxLength(30)],
    }),
    stockUnitName: new FormControl('', {
      nonNullable: true,
      validators: [Validators.maxLength(30)],
    }),
    unitsPerStockUnit: new FormControl<number | null>(null, [Validators.min(0.001)]),
    startingQuantity: new FormControl(0, {
      nonNullable: true,
      validators: [Validators.min(0)],
    }),
    costPrice: new FormControl<number | null>(null, [Validators.min(0)]),
    yieldPercent: new FormControl<number | null>(100, [Validators.min(0.01), Validators.max(100)]),
    warningQuantity: new FormControl<number | null>(null, [Validators.min(0)]),
    criticalQuantity: new FormControl<number | null>(null, [Validators.min(0)]),
    wasteApprovalLimit: new FormControl<number | null>(null, [Validators.min(0)]),
    allowNegativeStock: new FormControl(true, { nonNullable: true }),
    isActive: new FormControl(true, { nonNullable: true }),
  });

  protected itemId: string | null = null;
  private skipGuard = false;
  private modalStackId: number | null = null;
  private pendingDeactivateResolve: ((value: boolean) => void) | null = null;

  public ngOnInit(): void {
    this.setupStockUnitBehavior();

    const id = this.route.snapshot.paramMap.get('id');
    if (!id) {
      this.syncUnitsPerStockUnitState();
      return;
    }

    this.isEditMode.set(true);
    this.itemId = id;
    this.inventoryForm.controls.startingQuantity.disable();
    this.loadInventoryItem(id);
  }

  protected saveInventoryItem(): void {
    if (this.inventoryForm.invalid || this.isSaving() || this.stockedEmpty()) {
      this.inventoryForm.markAllAsTouched();
      return;
    }

    const value = this.inventoryForm.getRawValue();
    this.isSaving.set(true);

    if (this.isEditMode() && this.itemId) {
      this.inventoryService
        .updateInventoryItem({
          id: this.itemId,
          name: value.name,
          sku: value.sku || null,
          barcode: value.barcode || null,
          unitName: value.unitName,
          stockUnitName: value.stockUnitName || null,
          unitsPerStockUnit: value.unitsPerStockUnit,
          costPrice: value.costPrice,
          yieldPercent: value.yieldPercent,
          warningQuantity: value.warningQuantity,
          criticalQuantity: value.criticalQuantity,
          wasteApprovalLimit: this.toOptionalNumber(value.wasteApprovalLimit),
          allowNegativeStock: value.allowNegativeStock,
          isActive: value.isActive,
        })
        .subscribe({
          next: (item) => this.saveStockedAtThenFinish(item.id),
          error: (err) => this.handleSaveError(err),
        });
      return;
    }

    this.inventoryService
      .createInventoryItem({
        name: value.name,
        sku: value.sku || null,
        barcode: value.barcode || null,
        unitName: value.unitName,
        stockUnitName: value.stockUnitName || null,
        unitsPerStockUnit: value.unitsPerStockUnit,
        startingQuantity: Number(value.startingQuantity ?? 0),
        costPrice: value.costPrice,
        yieldPercent: value.yieldPercent,
        warningQuantity: value.warningQuantity,
        criticalQuantity: value.criticalQuantity,
        wasteApprovalLimit: this.toOptionalNumber(value.wasteApprovalLimit),
        allowNegativeStock: value.allowNegativeStock,
        isActive: value.isActive,
      })
      .subscribe({
        next: (item) => this.afterSave('Item created.', item.id),
        error: (err) => this.handleSaveError(err),
      });
  }

  public canDeactivate(): boolean | Promise<boolean> {
    if (this.skipGuard || (!this.inventoryForm.dirty && !this.stockedDirty())) {
      return true;
    }

    this.showDiscardModal.set(true);
    this.modalStackId = this.modalStack.push(() => this.cancelDiscard());

    return new Promise<boolean>((resolve) => {
      this.pendingDeactivateResolve = resolve;
    });
  }

  protected goBack(): void {
    if (this.isEditMode() && this.itemId) {
      this.router.navigateByUrl(AppRoutes.InventoryItemDetailsById(this.itemId));
    } else {
      this.router.navigateByUrl(AppRoutes.InventoryItems);
    }
  }

  protected confirmDiscard(): void {
    this.removeFromStack();
    this.showDiscardModal.set(false);

    if (this.pendingDeactivateResolve) {
      this.pendingDeactivateResolve(true);
      this.pendingDeactivateResolve = null;
    }
  }

  protected cancelDiscard(): void {
    this.removeFromStack();
    this.showDiscardModal.set(false);

    if (this.pendingDeactivateResolve) {
      this.pendingDeactivateResolve(false);
      this.pendingDeactivateResolve = null;
    }
  }

  protected hasError(controlName: string): boolean {
    const control = this.inventoryForm.get(controlName);
    return !!control && control.invalid && control.touched;
  }

  protected getErrorMessage(controlName: string): string | null {
    const control = this.inventoryForm.get(controlName);

    if (!control || !control.errors || !control.touched) {
      return null;
    }

    if (control.errors['required']) {
      return `${this.getFieldLabel(controlName)} is required`;
    }

    if (control.errors['maxlength']) {
      return `${this.getFieldLabel(controlName)} cannot exceed ${control.errors['maxlength'].requiredLength} characters`;
    }

    if (control.errors['min']) {
      return `${this.getFieldLabel(controlName)} must be at least ${control.errors['min'].min}`;
    }

    return null;
  }

  private loadInventoryItem(id: string): void {
    this.isLoading.set(true);
    this.inventoryService.getInventoryItem(id).subscribe({
      next: (item) => {
        this.inventoryForm.patchValue(
          {
            name: item.name,
            sku: item.sku ?? '',
            barcode: item.barcode ?? '',
            unitName: item.unitName,
            stockUnitName: item.stockUnitName ?? '',
            unitsPerStockUnit: item.unitsPerStockUnit ?? null,
            startingQuantity: 0,
            costPrice: item.costPrice ?? null,
            yieldPercent: item.yieldPercent ?? 100,
            warningQuantity: item.warningQuantity ?? null,
            criticalQuantity: item.criticalQuantity ?? null,
            wasteApprovalLimit: item.wasteApprovalLimit ?? null,
            allowNegativeStock: item.allowNegativeStock,
            isActive: item.isActive,
          },
          { emitEvent: false },
        );
        this.itemName.set(item.name);
        this.lastUpdatedAt.set(item.updatedAt || item.createdAt);
        this.priceHistory.set(item.priceHistory || []);
        this.productLinks.set(item.productLinks || []);
        this.savedUnitName.set(item.unitName);
        this.savedQuantity.set(item.currentQuantity);
        this.loadAlertRecipients(item.id);
        this.loadStockedAt(item.id);
        this.syncUnitsPerStockUnitState();
        this.inventoryForm.markAsPristine();
        this.isLoading.set(false);
      },
      error: (err) => {
        this.alertService.error(err.message);
        this.isLoading.set(false);
      },
    });
  }

  protected setStockedMode(mode: BranchPickerMode): void {
    this.stockedMode.set(mode);
    if (mode === 'all') {
      this.stockedSelected.set(new Set(this.stockedRows().map((row) => row.branchId)));
    }
  }

  protected toggleStockedBranch(branchId: string): void {
    this.stockedSelected.update((current) => {
      const next = new Set(current);
      if (!next.delete(branchId)) {
        next.add(branchId);
      }

      return next;
    });
  }

  protected stockedNote = (row: BranchPickerRow): string | null => {
    const quantity = this.stockedHolding()[row.branchId];
    return quantity ? `${quantity} ${this.savedUnitAbbreviation()} on hand` : null;
  };

  protected saveAlertRecipients(): void {
    if (!this.itemId || this.isSavingRecipients()) {
      return;
    }

    const { mode, people } = this.recipientForm.getRawValue();
    const chosen = this.alertCandidates()
      .filter((_, index) => people[index])
      .map((candidate) => candidate.userId);
    if (mode === 'chosen' && chosen.length === 0) {
      this.alertService.error('Choose at least one person, or go back to the default.');
      return;
    }

    this.isSavingRecipients.set(true);
    this.inventoryService.setAlertRecipients(this.itemId, mode === 'chosen' ? chosen : []).subscribe({
      next: (result) => {
        this.applyAlertRecipients(result);
        this.isSavingRecipients.set(false);
        this.alertService.success('Alert recipients saved.');
      },
      error: (err) => {
        this.alertService.error(err.message);
        this.isSavingRecipients.set(false);
      },
    });
  }

  private loadAlertRecipients(itemId: string): void {
    this.inventoryService.getAlertRecipients(itemId).subscribe({
      next: (result) => this.applyAlertRecipients(result),
      error: () => this.alertCandidates.set([]),
    });
  }

  private applyAlertRecipients(result: ItemAlertRecipientsDto): void {
    this.alertCandidates.set(result.candidates);
    this.alertDefault.set(result.defaultDescription);
    this.recipientForm.controls.people.clear();
    for (const candidate of result.candidates) {
      this.recipientForm.controls.people.push(
        new FormControl(result.selectedUserIds.includes(candidate.userId), { nonNullable: true }),
      );
    }

    this.recipientForm.controls.mode.setValue(result.selectedUserIds.length > 0 ? 'chosen' : 'default');
  }

  private loadStockedAt(itemId: string): void {
    this.stockedItemId.set(itemId);
  }

  private fetchStockedAt(itemId: string): void {
    if (this.stockedLoadedFor === itemId) {
      return;
    }

    this.stockedLoadedFor = itemId;
    this.inventoryService.getItemBranchSettings(itemId).subscribe({
      next: (stocks) => {
        const rows = stocks.map((stock) => ({
          branchId: stock.branchId,
          name: stock.branchName,
          code: stock.branchCode,
          isMain: this.branchService.branches().find((branch) => branch.id === stock.branchId)?.isMain ?? false,
          locked: false,
        }));
        const selected = new Set(stocks.filter((stock) => stock.isStocked !== false).map((stock) => stock.branchId));
        this.stockedRows.set(rows);
        this.stockedHolding.set(Object.fromEntries(stocks.filter((stock) => stock.quantity !== 0).map((stock) => [stock.branchId, stock.quantity])));
        this.stockedSelected.set(selected);
        this.stockedOriginal.set(new Set(selected));
        this.stockedMode.set(selected.size === rows.length ? 'all' : 'some');
      },
      error: (err) => this.alertService.error(err.message),
    });
  }

  private saveStockedAtThenFinish(itemId: string): void {
    if (!this.showStockedAt() || !this.stockedDirty()) {
      this.afterSave('Item updated.', itemId);
      return;
    }

    this.inventoryService.setItemStockedAt(itemId, [...this.stockedSelected()]).subscribe({
      next: () => this.afterSave('Item updated.', itemId),
      error: (err) => {
        // The item itself is saved; only the branches were refused. Stay here so the message can be read and fixed.
        this.isSaving.set(false);
        this.inventoryForm.markAsPristine();
        this.alertService.error(err.message);
      },
    });
  }

  private afterSave(message: string, itemId: string): void {
    this.isSaving.set(false);
    this.skipGuard = true;
    this.alertService.success(message);
    this.router.navigateByUrl(AppRoutes.InventoryItemDetailsById(itemId));
  }

  private handleSaveError(err: Error): void {
    this.isSaving.set(false);
    this.alertService.error(err.message);
  }

  private setupStockUnitBehavior(): void {
    this.inventoryForm.controls.unitName.valueChanges.subscribe(() => {
      this.syncUnitsPerStockUnitState();
    });

    this.inventoryForm.controls.stockUnitName.valueChanges.subscribe(() => {
      this.syncUnitsPerStockUnitState();
    });
  }

  private syncUnitsPerStockUnitState(): void {
    const baseUnit = this.inventoryForm.controls.unitName.value;
    const stockUnit = this.inventoryForm.controls.stockUnitName.value;
    const unitsPerStockUnit = this.inventoryForm.controls.unitsPerStockUnit;
    const usesBaseUnit = !stockUnit || stockUnit === baseUnit;

    if (usesBaseUnit) {
      if (stockUnit === baseUnit) {
        this.inventoryForm.controls.stockUnitName.setValue('', { emitEvent: false });
      }
      unitsPerStockUnit.reset(null, { emitEvent: false });
      unitsPerStockUnit.disable({ emitEvent: false });
      return;
    }

    unitsPerStockUnit.enable({ emitEvent: false });
  }

  private removeFromStack(): void {
    if (this.modalStackId !== null) {
      this.modalStack.remove(this.modalStackId);
      this.modalStackId = null;
    }
  }

  private getFieldLabel(controlName: string): string {
    const labels: Record<string, string> = {
      name: 'Name',
      sku: 'SKU',
      barcode: 'Barcode',
      unitName: 'Unit',
      stockUnitName: 'Stock unit',
      unitsPerStockUnit: 'Units per stock unit',
      startingQuantity: 'Starting stock',
      costPrice: 'Cost price',
      yieldPercent: 'Usable share',
      warningQuantity: 'Warning level',
      criticalQuantity: 'Critical level',
      wasteApprovalLimit: 'Waste approval limit',
    };

    return labels[controlName] || controlName;
  }

  private toOptionalNumber(value: number | string | null): number | null {
    if (value === null || value === '') {
      return null;
    }

    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }

  protected openPriceHistory(): void {
    this.isHistoryOpen.set(true);
  }

  protected closePriceHistory(): void {
    this.isHistoryOpen.set(false);
  }

  protected openProductLinksManager(): void {
    if (!this.itemId) {
      this.alertService.error('Please save the item first before managing product links.');
      return;
    }

    const modal = document.querySelector('#product-item-links-modal') as HTMLDialogElement;
    if (!modal) {
      return;
    }

    this.productItemLinksSelector.open(
      this.itemId,
      this.productLinks(),
      this.savedUnitName(),
      this.savedQuantity(),
    );

    modal.showModal();
    this.productItemLinksSelector.registerOnStack();
  }

  protected onProductLinksSaved(item: ItemDto): void {
    this.productLinks.set(item.productLinks || []);
  }
}
