import { DatePipe, DecimalPipe } from '@angular/common';
import { Component, computed, inject, OnInit, signal } from '@angular/core';
import { AbstractControl, FormArray, FormControl, FormGroup, ReactiveFormsModule, ValidationErrors, Validators } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { HttpErrorMessages } from '@core/messages';
import {
  AlertService,
  AuthService,
  BranchService,
  ConnectivityService,
  InventoryService,
  ListStateService,
  StockTransferService,
} from '@core/services';
import { DEFAULT_PAGE_SIZE, PAGE_SIZE_OPTIONS, isPageSizeOption } from '@shared/calculations/pagination';
import { ConnectionErrorComponent, IconComponent, PullToRefreshComponent, SideDrawerComponent } from '@shared/components';
import { FilterButtonComponent } from '@shared/components/filter-button/filter-button';
import { ConfirmDialogComponent } from '@shared/components/confirm-dialog/confirm-dialog';
import { PaginationComponent } from '@shared/components/pagination/pagination';
import { SortDirection, SortHeaderComponent } from '@shared/components/sort-header/sort-header';
import { ItemDto, StockTransferSummaryDto } from '@shared/models';
import { readPageParam, writePageParam } from '@shared/utils/list-page-url';
import { Subscription } from 'rxjs';

type TransferSortColumn = 'from' | 'to' | 'items' | 'created';

const STOCK_IT_THERE_QUESTION = 'Stock it there?';

@Component({
  selector: 'app-stock-transfers',
  imports: [
    ConfirmDialogComponent,
    ConnectionErrorComponent,
    DatePipe,
    DecimalPipe,
    IconComponent,
    PaginationComponent,
    FilterButtonComponent,
    PullToRefreshComponent,
    ReactiveFormsModule,
    SideDrawerComponent,
    SortHeaderComponent,
  ],
  templateUrl: './stock-transfers.html',
  host: { class: 'flex-1 min-h-0' },
})
export class StockTransfersComponent implements OnInit {
  private readonly transfers = inject(StockTransferService);
  private readonly inventory = inject(InventoryService);
  private readonly alertService = inject(AlertService);
  private readonly router = inject(Router);
  private readonly activatedRoute = inject(ActivatedRoute);
  private readonly listState = inject(ListStateService);
  protected readonly auth = inject(AuthService);
  protected readonly branchService = inject(BranchService);
  private readonly connectivity = inject(ConnectivityService);

  protected readonly isOnline = this.connectivity.isOnline;

  protected readonly rows = signal<StockTransferSummaryDto[]>([]);
  protected readonly totalCount = signal(0);
  protected readonly page = signal(readPageParam(inject(ActivatedRoute)));
  protected readonly pageSize = signal<number>(DEFAULT_PAGE_SIZE);
  protected readonly pageSizeOptions = PAGE_SIZE_OPTIONS;
  protected readonly sortColumn = signal<TransferSortColumn | null>(null);
  protected readonly sortDirection = signal<SortDirection>('asc');
  protected readonly isLoading = signal(false);
  protected readonly isReloading = signal(false);
  protected readonly isRefreshing = signal(false);
  protected readonly connectionFailed = signal(false);
  protected readonly isFormOpen = signal(false);
  protected readonly isSaving = signal(false);
  protected readonly showDiscardModal = signal(false);
  protected readonly items = signal<ItemDto[]>([]);
  protected readonly destinations = computed(() =>
    this.branchService.branches().filter((b) => b.isActive && b.id !== this.branchService.activeId()),
  );
  protected readonly canMove = computed(
    () => this.auth.canWriteStockMovements() && !this.branchService.isAllSelected() && this.destinations().length > 0,
  );
  protected readonly form = new FormGroup({
    toBranchId: new FormControl('', { nonNullable: true, validators: [Validators.required] }),
    notes: new FormControl('', { nonNullable: true, validators: [Validators.maxLength(500)] }),
    lines: new FormArray<FormGroup<{ itemId: FormControl<string>; quantity: FormControl<number | null> }>>([]),
  });

  protected readonly isFiltersOpen = signal(false);
  protected readonly fromFilter = signal<string[]>([]);
  protected readonly toFilter = signal<string[]>([]);
  protected readonly focusedId = signal<string | null>(null);
  protected readonly pendingStockAtMessage = signal<string | null>(null);
  protected readonly branchOptions = computed(() => this.branchService.branches().filter((branch) => branch.isActive));
  protected readonly activeFilterCount = computed(
    () => (this.fromFilter().length > 0 ? 1 : 0) + (this.toFilter().length > 0 ? 1 : 0),
  );
  private focusedRow: StockTransferSummaryDto | null = null;
  protected readonly visibleRows = computed(() => {
    const focus = this.focusedId();
    const rows = this.rows();
    return focus && this.focusedRow && !rows.some((row) => row.id === focus) ? [this.focusedRow, ...rows] : rows;
  });
  private loadRequest: Subscription | null = null;

  public ngOnInit(): void {
    const saved = this.listState.load<{ pageSize?: number }>('inventory:stock-transfers', {});
    this.pageSize.set(isPageSizeOption(saved.pageSize) ? (saved.pageSize as number) : DEFAULT_PAGE_SIZE);
    const focus = this.activatedRoute.snapshot.queryParamMap.get('focus');
    if (focus) {
      this.openFocused(focus);
    }

    this.load();
  }

  protected openFilters(): void {
    this.isFiltersOpen.set(true);
  }

  protected closeFilters(): void {
    this.isFiltersOpen.set(false);
  }

  protected isFilterOn(side: 'from' | 'to', branchId: string): boolean {
    return (side === 'from' ? this.fromFilter() : this.toFilter()).includes(branchId);
  }

  protected toggleFilter(side: 'from' | 'to', branchId: string): void {
    const target = side === 'from' ? this.fromFilter : this.toFilter;
    const current = target();
    target.set(current.includes(branchId) ? current.filter((id) => id !== branchId) : [...current, branchId]);
    this.reloadFromFirstPage();
  }

  protected clearFilter(side: 'from' | 'to'): void {
    (side === 'from' ? this.fromFilter : this.toFilter).set([]);
    this.reloadFromFirstPage();
  }

  protected confirmStockAtDestination(): void {
    this.pendingStockAtMessage.set(null);
    this.submit(true);
  }

  protected cancelStockAtDestination(): void {
    this.pendingStockAtMessage.set(null);
  }

  protected destinationName(): string {
    return this.branchService.branches().find((branch) => branch.id === this.form.controls.toBranchId.value)?.name ?? 'that branch';
  }

  protected get lines(): FormArray<FormGroup<{ itemId: FormControl<string>; quantity: FormControl<number | null> }>> {
    return this.form.controls.lines;
  }

  protected unitOf(itemId: string): string {
    return this.items().find((i) => i.id === itemId)?.unitName ?? '';
  }

  protected availableOf(itemId: string): number | null {
    return this.items().find((i) => i.id === itemId)?.currentQuantity ?? null;
  }

  protected openForm(): void {
    this.isFormOpen.set(true);
    if (this.lines.length === 0) {
      this.addLine();
    }

    this.inventory.getInventoryItems({ isActive: true }).subscribe({
      next: (items) => {
        this.items.set(items);
        this.lines.controls.forEach((line) => line.controls.quantity.updateValueAndValidity());
      },
      error: (err: Error) => this.alertService.error(err.message),
    });
  }

  protected cancelForm(): void {
    if (this.form.dirty) {
      this.showDiscardModal.set(true);
      return;
    }

    this.closeForm();
  }

  protected confirmDiscard(): void {
    this.showDiscardModal.set(false);
    this.closeForm();
  }

  protected keepEditing(): void {
    this.showDiscardModal.set(false);
  }

  protected closeForm(): void {
    this.showDiscardModal.set(false);
    this.isFormOpen.set(false);
    this.form.reset();
    this.lines.clear();
  }

  protected addLine(): void {
    const itemId = new FormControl('', { nonNullable: true, validators: [Validators.required] });
    const quantity = new FormControl<number | null>(null, [
      Validators.required,
      Validators.min(0.001),
      (control: AbstractControl): ValidationErrors | null => this.exceedsAvailable(itemId.value, control.value),
    ]);

    itemId.valueChanges.subscribe(() => quantity.updateValueAndValidity());
    this.lines.push(new FormGroup({ itemId, quantity }));
  }

  protected removeLine(index: number): void {
    if (this.lines.length > 1) {
      this.lines.removeAt(index);
    }
  }

  protected toggleSort(column: TransferSortColumn): void {
    if (this.sortColumn() === column) {
      this.sortDirection.update((direction) => (direction === 'asc' ? 'desc' : 'asc'));
    } else {
      this.sortColumn.set(column);
      this.sortDirection.set('asc');
    }

    this.reloadFromFirstPage();
  }

  protected refresh(): void {
    this.isRefreshing.set(true);
    this.load();
  }

  protected goToPage(page: number): void {
    this.page.set(page);
    writePageParam(this.router, this.activatedRoute, page);
    this.load();
  }

  protected changePageSize(size: number): void {
    this.pageSize.set(size);
    this.listState.save('inventory:stock-transfers', { pageSize: size });
    this.reloadFromFirstPage();
  }

  protected submit(stockAtDestination = false): void {
    this.form.markAllAsTouched();
    if (this.form.invalid || this.isSaving() || !this.isOnline()) {
      return;
    }

    const value = this.form.getRawValue();
    this.isSaving.set(true);
    this.transfers
      .createTransfer({
        toBranchId: value.toBranchId,
        notes: value.notes.trim() || null,
        lines: value.lines.map((l) => ({ itemId: l.itemId, quantity: l.quantity ?? 0 })),
        stockAtDestination: stockAtDestination || undefined,
      })
      .subscribe({
        next: () => {
          this.isSaving.set(false);
          this.alertService.success('Stock moved.');
          this.closeForm();
          this.reloadFromFirstPage();
        },
        error: (err: Error) => {
          this.isSaving.set(false);
          // The server asks first when the receiving branch does not carry an item yet; saying yes sends the same move again.
          if (err.message.endsWith(STOCK_IT_THERE_QUESTION)) {
            this.pendingStockAtMessage.set(err.message);
            return;
          }

          this.alertService.error(err.message);
        },
      });
  }

  // A link or a bell row to one transfer: found in any branch the person may use, the app moves to that branch first, and the row is
  // highlighted and focused once the list is shown.
  private openFocused(id: string): void {
    this.transfers.getTransfer(id).subscribe({
      next: (detail) => {
        const { fromBranchId, toBranchId } = detail.summary;
        const active = this.branchService.activeId();
        if (active !== fromBranchId && active !== toBranchId && !this.branchService.isAllSelected()) {
          const target = [toBranchId, fromBranchId].find((branch) => this.branchService.branches().some((mine) => mine.id === branch && mine.isActive));
          if (this.branchService.switchForRecord(target)) {
            return;
          }
        }

        this.focusedRow = detail.summary;
        this.focusedId.set(id);
        setTimeout(() => document.querySelector<HTMLElement>(`[data-transfer-id="${id}"]`)?.focus());
      },
      error: () => this.alertService.error('We could not find that record in your branches.'),
    });
  }

  private exceedsAvailable(itemId: string, quantity: number | null): ValidationErrors | null {
    const available = this.availableOf(itemId);

    return available !== null && typeof quantity === 'number' && quantity > available ? { exceeds: { available } } : null;
  }

  private reloadFromFirstPage(): void {
    this.page.set(1);
    writePageParam(this.router, this.activatedRoute, 1);
    this.load();
  }

  private load(): void {
    const firstLoad = this.rows().length === 0;
    this.isLoading.set(firstLoad);
    this.isReloading.set(!firstLoad);
    this.connectionFailed.set(false);
    this.loadRequest?.unsubscribe();

    this.loadRequest = this.transfers
      .getTransfersPaged({
        sortBy: this.sortColumn(),
        sortDirection: this.sortColumn() ? this.sortDirection() : null,
        fromBranchIds: this.fromFilter(),
        toBranchIds: this.toFilter(),
        page: this.page(),
        pageSize: this.pageSize(),
      })
      .subscribe({
        next: (result) => {
          this.rows.set([...result.items]);
          this.totalCount.set(result.totalCount);
          if (result.page !== this.page()) {
            this.page.set(result.page);
            writePageParam(this.router, this.activatedRoute, result.page);
          }

          this.isLoading.set(false);
          this.isReloading.set(false);
          this.isRefreshing.set(false);
        },
        error: (err: Error) => {
          this.connectionFailed.set(err.message === HttpErrorMessages.NetworkUnavailable);
          this.isLoading.set(false);
          this.isReloading.set(false);
          this.isRefreshing.set(false);
          this.alertService.error(err.message);
        },
      });
  }
}
