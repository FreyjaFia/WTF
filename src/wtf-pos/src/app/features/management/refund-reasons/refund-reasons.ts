import { Component, computed, inject, input, OnDestroy, OnInit, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { Capacitor } from '@capacitor/core';
import { AlertService, AuthService, ModalStackService, RefundReasonService } from '@core/services';
import { HttpErrorMessages } from '@core/messages';
import { BadgeComponent, ConnectionErrorComponent, IconComponent } from '@shared/components';
import { FilterButtonComponent } from '@shared/components/filter-button/filter-button';
import { SideDrawerComponent } from '@shared/components/side-drawer/side-drawer';
import { ConfirmDialogComponent } from '@shared/components/confirm-dialog/confirm-dialog';
import { PullToRefreshComponent } from '@shared/components/pull-to-refresh/pull-to-refresh';
import { SortDirection, SortHeaderComponent } from '@shared/components/sort-header/sort-header';
import {
  REFUND_APPLIES_TO_LABELS,
  RefundAppliesTo,
  RefundReasonDto,
  SaveRefundReasonDto,
} from '@shared/models';
import { PaginationComponent } from '@shared/components/pagination/pagination';
import { ClientPager } from '@shared/utils/client-pager';

type ReasonDialog = 'edit' | 'deactivate' | 'restore';

type SortColumn = 'name' | 'applies' | 'status' | 'order';

type StatusFilter = 'all' | 'active' | 'inactive';

type AppliesFilter = 'all' | 'cancel' | 'refund';

@Component({
  selector: 'app-refund-reasons',
  imports: [PaginationComponent, 
    ConnectionErrorComponent,
    RouterLink,
    ReactiveFormsModule,
    BadgeComponent,
    ConfirmDialogComponent,
    IconComponent,
    PullToRefreshComponent,
    SortHeaderComponent,
    FilterButtonComponent,
    SideDrawerComponent,
  ],
  templateUrl: './refund-reasons.html',
  host: { class: 'flex-1 min-h-0' },
})
export class RefundReasonsComponent implements OnInit, OnDestroy {
  public readonly backRoute = input<string | null>(null);

  private readonly refundReasonService = inject(RefundReasonService);
  private readonly authService = inject(AuthService);
  private readonly alertService = inject(AlertService);
  private readonly modalStack = inject(ModalStackService);

  protected readonly isAndroid = Capacitor.getPlatform() === 'android';
  protected readonly appliesLabels = REFUND_APPLIES_TO_LABELS;
  protected readonly statusOptions: { value: StatusFilter; label: string }[] = [
    { value: 'all', label: 'All' },
    { value: 'active', label: 'Active' },
    { value: 'inactive', label: 'Inactive' },
  ];
  protected readonly appliesOptions: { value: AppliesFilter; label: string }[] = [
    { value: 'all', label: 'All' },
    { value: 'cancel', label: 'Cancels' },
    { value: 'refund', label: 'Refunds' },
  ];
  protected readonly canManage = computed(() => this.authService.canManageRefundReasons());
  protected readonly reasons = signal<RefundReasonDto[]>([]);
  protected readonly isFiltersOpen = signal(false);
  protected readonly statusFilter = signal<StatusFilter>('all');
  protected readonly appliesFilter = signal<AppliesFilter>('all');
  protected readonly activeFilterCount = computed(
    () => Number(this.statusFilter() !== 'all') + Number(this.appliesFilter() !== 'all'),
  );
  protected readonly filteredReasons = computed(() => {
    const status = this.statusFilter();
    const applies = this.appliesFilter();
    return this.reasons().filter((reason) => {
      if (status !== 'all' && reason.isActive !== (status === 'active')) {
        return false;
      }

      if (applies === 'cancel') {
        return (reason.appliesTo & RefundAppliesTo.Cancel) !== 0;
      }

      return applies !== 'refund' || (reason.appliesTo & RefundAppliesTo.Refund) !== 0;
    });
  });
  protected readonly isLoading = signal(false);
  protected readonly connectionFailed = signal(false);
  protected readonly isRefreshing = signal(false);
  protected readonly isSaving = signal(false);
  protected readonly dialog = signal<ReasonDialog | null>(null);
  protected readonly selected = signal<RefundReasonDto | null>(null);
  protected readonly formError = signal<string | null>(null);
  protected readonly sortColumn = signal<SortColumn | null>(null);
  protected readonly sortDirection = signal<SortDirection>('asc');
  protected readonly pager = new ClientPager(
    computed(() => this.sortedReasons()),
    'management:refund-reasons',
    computed(() => [
      this.sortColumn(),
      this.sortDirection(),
      this.statusFilter(),
      this.appliesFilter(),
    ]),
  );
  protected readonly sortedReasons = computed(() => {
    const column = this.sortColumn();
    const factor = this.sortDirection() === 'asc' ? 1 : -1;
    return [...this.filteredReasons()].sort((a, b) => {
      if (column) {
        const byColumn =
          column === 'name'
            ? a.name.localeCompare(b.name)
            : column === 'applies'
              ? a.appliesTo - b.appliesTo
              : column === 'status'
                ? Number(a.isActive) - Number(b.isActive)
                : a.sortOrder - b.sortOrder;
        if (byColumn !== 0) {
          return byColumn * factor;
        }
      }

      return (
        Number(b.isActive) - Number(a.isActive) ||
        a.sortOrder - b.sortOrder ||
        a.name.localeCompare(b.name)
      );
    });
  });
  protected readonly form = new FormGroup({
    name: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, Validators.maxLength(80)],
    }),
    requiresNote: new FormControl(false, { nonNullable: true }),
    appliesTo: new FormControl<number>(RefundAppliesTo.Both, { nonNullable: true }),
    sortOrder: new FormControl(0, {
      nonNullable: true,
      validators: [Validators.required, Validators.min(0)],
    }),
  });

  private modalStackId: number | null = null;

  public ngOnInit(): void {
    this.loadReasons();
  }

  public ngOnDestroy(): void {
    this.removeFromStack();
  }

  protected toggleSort(column: SortColumn): void {
    if (this.sortColumn() === column) {
      this.sortDirection.set(this.sortDirection() === 'asc' ? 'desc' : 'asc');
    } else {
      this.sortColumn.set(column);
      this.sortDirection.set('asc');
    }
  }

  protected openFilters(): void {
    this.isFiltersOpen.set(true);
  }

  protected closeFilters(): void {
    this.isFiltersOpen.set(false);
  }

  protected setStatusFilter(value: StatusFilter): void {
    this.statusFilter.set(value);
  }

  protected setAppliesFilter(value: AppliesFilter): void {
    this.appliesFilter.set(value);
  }

  protected refresh(): void {
    this.isRefreshing.set(true);
    this.loadReasons();
  }

  protected openAdd(): void {
    const nextOrder = this.reasons().reduce((max, r) => Math.max(max, r.sortOrder), 0) + 10;
    this.selected.set(null);
    this.form.reset({
      name: '',
      requiresNote: false,
      appliesTo: RefundAppliesTo.Both,
      sortOrder: nextOrder,
    });
    this.form.controls.requiresNote.enable();
    this.openDialog('edit');
  }

  protected openEdit(reason: RefundReasonDto): void {
    this.selected.set(reason);
    this.form.reset({
      name: reason.name,
      requiresNote: reason.requiresNote,
      appliesTo: reason.appliesTo,
      sortOrder: reason.sortOrder,
    });

    if (reason.isSystem && reason.requiresNote) {
      this.form.controls.requiresNote.disable();
    } else {
      this.form.controls.requiresNote.enable();
    }

    this.openDialog('edit');
  }

  protected openDeactivate(reason: RefundReasonDto): void {
    this.selected.set(reason);
    this.openDialog('deactivate');
  }

  protected openRestore(reason: RefundReasonDto): void {
    this.selected.set(reason);
    this.openDialog('restore');
  }

  protected closeDialog(): void {
    if (this.isSaving()) {
      return;
    }

    this.dialog.set(null);
    this.selected.set(null);
    this.formError.set(null);
    this.removeFromStack();
  }

  protected saveReason(): void {
    this.form.markAllAsTouched();
    const name = this.form.controls.name.value.trim();
    if (this.form.invalid || name.length === 0) {
      this.formError.set('Enter a name of up to 80 characters and a sort order of 0 or more.');
      return;
    }

    const dto: SaveRefundReasonDto = {
      name,
      requiresNote: this.form.getRawValue().requiresNote,
      appliesTo: Number(this.form.controls.appliesTo.value),
      sortOrder: Number(this.form.controls.sortOrder.value),
    };
    const current = this.selected();
    const request = current
      ? this.refundReasonService.updateReason(current.id, dto)
      : this.refundReasonService.createReason(dto);

    this.isSaving.set(true);
    this.formError.set(null);
    request.subscribe({
      next: (saved) => {
        this.upsert(saved);
        this.isSaving.set(false);
        this.alertService.success(current ? 'Refund reason saved.' : 'Refund reason added.');
        this.closeDialog();
      },
      error: (err: Error) => {
        this.isSaving.set(false);
        this.formError.set(err.message);
      },
    });
  }

  protected confirmDeactivate(): void {
    const reason = this.selected();
    if (!reason) {
      return;
    }

    this.isSaving.set(true);
    this.refundReasonService.deactivateReason(reason.id).subscribe({
      next: (saved) => {
        this.upsert(saved);
        this.isSaving.set(false);
        this.alertService.success(`${saved.name} is turned off.`);
        this.closeDialog();
      },
      error: (err: Error) => {
        this.isSaving.set(false);
        this.alertService.error(err.message);
      },
    });
  }

  protected confirmRestore(): void {
    const reason = this.selected();
    if (!reason) {
      return;
    }

    this.isSaving.set(true);
    this.refundReasonService.restoreReason(reason.id).subscribe({
      next: (saved) => {
        this.upsert(saved);
        this.isSaving.set(false);
        this.alertService.success(`${saved.name} is restored.`);
        this.closeDialog();
      },
      error: (err: Error) => {
        this.isSaving.set(false);
        this.alertService.error(err.message);
      },
    });
  }

  private openDialog(kind: ReasonDialog): void {
    this.formError.set(null);
    this.dialog.set(kind);
    this.removeFromStack();
    this.modalStackId = this.modalStack.push(() => this.closeDialog());
  }

  private upsert(saved: RefundReasonDto): void {
    const list = this.reasons();
    if (list.some((r) => r.id === saved.id)) {
      this.reasons.set(list.map((r) => (r.id === saved.id ? saved : r)));
    } else {
      this.reasons.set([...list, saved]);
    }
  }

  private removeFromStack(): void {
    if (this.modalStackId !== null) {
      this.modalStack.remove(this.modalStackId);
      this.modalStackId = null;
    }
  }

  private loadReasons(): void {
    this.isLoading.set(!this.isRefreshing());
    this.connectionFailed.set(false);
    this.refundReasonService.getReasons(true).subscribe({
      next: (reasons) => {
        this.reasons.set(reasons);
        this.isLoading.set(false);
        this.isRefreshing.set(false);
      },
      error: (err: Error) => {
        this.connectionFailed.set(err.message === HttpErrorMessages.NetworkUnavailable);
        this.alertService.error(err.message);
        this.isLoading.set(false);
        this.isRefreshing.set(false);
      },
    });
  }
}
