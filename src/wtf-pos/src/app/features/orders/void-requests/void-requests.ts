import { DatePipe, DecimalPipe } from '@angular/common';
import { Component, computed, effect, inject, OnDestroy, OnInit, signal, untracked } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { Capacitor } from '@capacitor/core';
import { HttpErrorMessages } from '@core/messages';
import {
  AlertService,
  AuthService,
  BranchService,
  ConnectivityService,
  ModalStackService,
  NeedsAttentionService,
  VoidRequestService,
} from '@core/services';
import {
  ConnectionErrorComponent,
  IconComponent,
  PullToRefreshComponent,
  SideDrawerComponent,
} from '@shared/components';
import { BadgeComponent, BadgeVariant } from '@shared/components/badge/badge';
import { FilterButtonComponent } from '@shared/components/filter-button/filter-button';
import { PaginationComponent } from '@shared/components/pagination/pagination';
import { SearchInputComponent } from '@shared/components/search-input/search-input';
import { SortDirection, SortHeaderComponent } from '@shared/components/sort-header/sort-header';
import { currentUserId } from '@core/services/tenant-context';
import { AppRoutes } from '@shared/constants/app-routes';
import {
  VOID_KIND_REFUNDED,
  VOID_REQUEST_STATUS_LABELS,
  VoidRequestDto,
  VoidRequestStatus,
} from '@shared/models';
import { ClientPager } from '@shared/utils/client-pager';

type VoidSortColumn = 'order' | 'reason' | 'requester' | 'age' | 'amount';
type StatusFilter = 'open' | 'all' | VoidRequestStatus;

const MAX_DECISION_NOTE_LENGTH = 200;

@Component({
  selector: 'app-void-requests',
  imports: [
    BadgeComponent,
    ConnectionErrorComponent,
    DatePipe,
    DecimalPipe,
    FilterButtonComponent,
    IconComponent,
    PaginationComponent,
    PullToRefreshComponent,
    SearchInputComponent,
    SideDrawerComponent,
    SortHeaderComponent,
  ],
  templateUrl: './void-requests.html',
  host: { class: 'flex-1 min-h-0' },
})
export class VoidRequests implements OnInit, OnDestroy {
  private readonly voidRequestService = inject(VoidRequestService);
  private readonly alertService = inject(AlertService);
  private readonly auth = inject(AuthService);
  private readonly attention = inject(NeedsAttentionService);
  private readonly modalStack = inject(ModalStackService);
  private readonly connectivity = inject(ConnectivityService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);

  protected readonly branchService = inject(BranchService);

  protected readonly statusOptions: { value: StatusFilter; label: string }[] = [
    { value: 'open', label: 'Waiting for a decision' },
    { value: 'all', label: 'Everything' },
    { value: VoidRequestStatus.Approved, label: 'Approved' },
    { value: VoidRequestStatus.Rejected, label: 'Rejected' },
    { value: VoidRequestStatus.Cancelled, label: 'Cancelled' },
    { value: VoidRequestStatus.Expired, label: 'Expired' },
    { value: VoidRequestStatus.Stale, label: 'Order changed' },
  ];
  protected readonly maxDecisionNoteLength = MAX_DECISION_NOTE_LENGTH;
  protected readonly isAndroidPlatform = Capacitor.getPlatform() === 'android';
  protected readonly isOnline = this.connectivity.isOnline;
  protected readonly isLoading = signal(false);
  protected readonly isRefreshing = signal(false);
  protected readonly connectionFailed = signal(false);
  protected readonly isDeciding = signal(false);
  protected readonly requests = signal<VoidRequestDto[]>([]);
  protected readonly statusFilter = signal<StatusFilter>('open');
  protected readonly requesterId = signal<string | null>(null);
  protected readonly search = signal('');
  protected readonly isFiltersOpen = signal(false);
  protected readonly sortColumn = signal<VoidSortColumn | null>('age');
  protected readonly sortDirection = signal<SortDirection>('asc');
  protected readonly selected = signal<VoidRequestDto | null>(null);
  protected readonly isRejecting = signal(false);
  protected readonly decisionNote = signal('');
  protected readonly decisionNoteError = signal<string | null>(null);
  protected readonly canApprove = computed(() => this.auth.canApproveVoids());
  protected readonly requesters = computed(() => {
    const known = new Map(this.requests().map((request) => [request.requestedBy, request.requestedByName]));
    return [...known.entries()]
      .map(([id, name]) => ({ id, name }))
      .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
  });
  protected readonly activeFilterCount = computed(
    () => (this.statusFilter() !== 'open' ? 1 : 0) + (this.requesterId() !== null ? 1 : 0),
  );
  protected readonly visibleRequests = computed(() => {
    const term = this.search().trim().toLowerCase();
    const requester = this.requesterId();
    return this.requests().filter(
      (request) =>
        (requester === null || request.requestedBy === requester) &&
        (!term ||
          `${request.orderNumber}`.includes(term.replace('#', '')) ||
          request.requestedByName.toLowerCase().includes(term) ||
          request.reasonName.toLowerCase().includes(term)),
    );
  });
  protected readonly sortedRequests = computed(() => {
    const column = this.sortColumn();
    const rows = [...this.visibleRequests()];
    if (!column) {
      return rows;
    }

    const direction = this.sortDirection() === 'asc' ? 1 : -1;
    const compare = (a: VoidRequestDto, b: VoidRequestDto): number => {
      switch (column) {
        case 'order':
          return a.orderNumber - b.orderNumber;
        case 'reason':
          return a.reasonName.localeCompare(b.reasonName, undefined, { sensitivity: 'base' });
        case 'requester':
          return a.requestedByName.localeCompare(b.requestedByName, undefined, { sensitivity: 'base' });
        case 'age':
          return a.requestedAt.localeCompare(b.requestedAt);
        case 'amount':
          return a.orderTotal - b.orderTotal;
      }
    };

    return rows.sort((a, b) => compare(a, b) * direction);
  });
  protected readonly pager = new ClientPager(
    this.sortedRequests,
    'orders:void-requests',
    computed(() => `${this.search()}|${this.sortColumn()}|${this.sortDirection()}|${this.statusFilter()}|${this.requesterId()}`),
  );
  protected readonly openCount = computed(
    () => this.requests().filter((request) => request.status === VoidRequestStatus.Open).length,
  );
  protected readonly openAmount = computed(() =>
    this.requests()
      .filter((request) => request.status === VoidRequestStatus.Open)
      .reduce((sum, request) => sum + request.orderTotal, 0),
  );

  private modalStackId: number | null = null;

  public constructor() {
    let wasOnline = this.connectivity.isOnline();
    effect(() => {
      const online = this.connectivity.isOnline();
      const reconnected = online && !wasOnline;
      wasOnline = online;

      if (reconnected && untracked(() => this.connectionFailed())) {
        untracked(() => this.load());
      }
    });
  }

  public ngOnInit(): void {
    this.load();
    const requestId = this.route.snapshot.queryParamMap.get('request');
    if (requestId) {
      this.openFromLink(requestId);
    }
  }

  public ngOnDestroy(): void {
    this.removeFromStack();
  }

  protected refresh(): void {
    this.isRefreshing.set(true);
    this.load();
  }

  protected load(): void {
    this.connectionFailed.set(false);
    this.isLoading.set(this.requests().length === 0);
    const status = this.statusFilter();
    this.voidRequestService
      .getRequests({
        status: status === 'all' ? null : status === 'open' ? VoidRequestStatus.Open : status,
        page: 1,
        pageSize: 100,
      })
      .subscribe({
        next: (result) => {
          this.requests.set(result.items);
          this.isLoading.set(false);
          this.isRefreshing.set(false);
          this.attention.refresh();
        },
        error: (err: Error) => {
          this.connectionFailed.set(err.message === HttpErrorMessages.NetworkUnavailable);
          this.alertService.error(err.message);
          this.isLoading.set(false);
          this.isRefreshing.set(false);
        },
      });
  }

  protected openFilters(): void {
    this.isFiltersOpen.set(true);
  }

  protected closeFilters(): void {
    this.isFiltersOpen.set(false);
  }

  protected setStatus(value: StatusFilter): void {
    this.statusFilter.set(value);
    this.load();
  }

  protected setRequester(value: string): void {
    this.requesterId.set(value || null);
  }

  protected toggleSort(column: VoidSortColumn): void {
    if (this.sortColumn() === column) {
      this.sortDirection.update((direction) => (direction === 'asc' ? 'desc' : 'asc'));
    } else {
      this.sortColumn.set(column);
      this.sortDirection.set('asc');
    }
  }

  protected statusLabel(request: VoidRequestDto): string {
    return VOID_REQUEST_STATUS_LABELS[request.status] ?? '';
  }

  protected statusVariant(request: VoidRequestDto): BadgeVariant {
    switch (request.status) {
      case VoidRequestStatus.Open:
        return 'amber';
      case VoidRequestStatus.Approved:
        return 'success';
      case VoidRequestStatus.Rejected:
        return 'error';
      default:
        return 'default';
    }
  }

  protected kindLabel(request: VoidRequestDto): string {
    return request.kind === VOID_KIND_REFUNDED ? 'Refund' : 'Cancel';
  }

  protected isOpen(request: VoidRequestDto): boolean {
    return request.status === VoidRequestStatus.Open;
  }

  protected canCancel(request: VoidRequestDto): boolean {
    return this.isOpen(request) && (this.canApprove() || request.requestedBy === currentUserId());
  }

  protected canDecide(request: VoidRequestDto): boolean {
    return this.isOpen(request) && this.canApprove() && request.requestedBy !== currentUserId();
  }

  protected openRequest(request: VoidRequestDto): void {
    this.selected.set(request);
    this.isRejecting.set(false);
    this.decisionNote.set('');
    this.decisionNoteError.set(null);
    if (this.modalStackId === null) {
      this.modalStackId = this.modalStack.push(() => this.closeRequest());
    }
  }

  protected closeRequest(): void {
    if (this.isDeciding()) {
      return;
    }

    this.selected.set(null);
    this.removeFromStack();
  }

  protected openOrder(request: VoidRequestDto): void {
    void this.router.navigateByUrl(AppRoutes.OrderDetailsById(request.orderId));
  }

  protected startReject(): void {
    this.isRejecting.set(true);
  }

  protected backFromReject(): void {
    this.isRejecting.set(false);
    this.decisionNoteError.set(null);
  }

  protected onDecisionNote(value: string): void {
    this.decisionNote.set(value.slice(0, MAX_DECISION_NOTE_LENGTH));
    if (this.decisionNoteError() && this.decisionNote().trim()) {
      this.decisionNoteError.set(null);
    }
  }

  protected approveSelected(): void {
    const request = this.selected();
    if (!request || this.isDeciding()) {
      return;
    }

    this.isDeciding.set(true);
    this.voidRequestService.approve(request.id).subscribe({
      next: () => {
        this.finishDecision();
        this.alertService.success(
          `${this.kindLabel(request)} approved. Order ${request.orderLabel || '#' + request.orderNumber} is ${request.kind === VOID_KIND_REFUNDED ? 'refunded' : 'cancelled'}.`,
        );
      },
      error: (err: Error) => {
        this.finishDecision();
        this.alertService.error(err.message);
      },
    });
  }

  protected rejectSelected(): void {
    const request = this.selected();
    if (!request || this.isDeciding()) {
      return;
    }

    const note = this.decisionNote().trim();
    if (!note) {
      this.decisionNoteError.set('Write a short reason for the cashier.');
      return;
    }

    this.isDeciding.set(true);
    this.voidRequestService.reject(request.id, note).subscribe({
      next: () => {
        this.finishDecision();
        this.alertService.success(`Request for order ${request.orderLabel || '#' + request.orderNumber} was not approved.`);
      },
      error: (err: Error) => {
        this.finishDecision();
        this.alertService.error(err.message);
      },
    });
  }

  protected cancelSelected(): void {
    const request = this.selected();
    if (!request || this.isDeciding()) {
      return;
    }

    this.isDeciding.set(true);
    this.voidRequestService.cancel(request.id).subscribe({
      next: () => {
        this.finishDecision();
        this.alertService.success('Request cancelled.');
      },
      error: (err: Error) => {
        this.finishDecision();
        this.alertService.error(err.message);
      },
    });
  }

  protected backToOrders(): void {
    void this.router.navigateByUrl(AppRoutes.OrdersList);
  }

  private finishDecision(): void {
    this.isDeciding.set(false);
    this.selected.set(null);
    this.removeFromStack();
    this.load();
  }

  private openFromLink(requestId: string): void {
    this.voidRequestService.getRequest(requestId).subscribe({
      next: (request) => {
        if (this.branchService.switchForRecord(request.branchId)) {
          return;
        }

        this.openRequest(request);
      },
      error: (err: Error) => this.alertService.error(err.message),
    });
  }

  private removeFromStack(): void {
    if (this.modalStackId !== null) {
      this.modalStack.remove(this.modalStackId);
      this.modalStackId = null;
    }
  }
}
