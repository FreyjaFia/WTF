import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { PlatformService } from '@core/services';
import { filterOnboardingRows } from '@shared/calculations';
import { FilterButtonComponent } from '@shared/components/filter-button/filter-button';
import { IconComponent } from '@shared/components/icons/icon/icon';
import { PaginationComponent } from '@shared/components/pagination/pagination';
import { PullToRefreshComponent } from '@shared/components/pull-to-refresh/pull-to-refresh';
import { SearchInputComponent } from '@shared/components/search-input/search-input';
import { SideDrawerComponent } from '@shared/components/side-drawer/side-drawer';
import { SortDirection, SortHeaderComponent } from '@shared/components/sort-header/sort-header';
import { AppRoutes } from '@shared/constants/app-routes';
import { InviteState, PLATFORM_STATUS, PlatformOnboardingRowDto } from '@shared/models/platform.models';
import { ClientPager } from '@shared/utils/client-pager';
import { PlatformChipComponent } from './platform-chip';
import { inviteStateLabel, inviteStateTone, statusTone } from './platform-labels';

type SortColumn = 'name' | 'status' | 'progress' | 'invite' | 'firstOrder' | 'age';

interface Option<T> {
  id: T;
  label: string;
}

const INVITE_ORDER: Record<InviteState, number> = { none: 0, open: 1, expired: 2, revoked: 3, accepted: 4 };

@Component({
  selector: 'app-platform-onboarding',
  imports: [
    DatePipe,
    ReactiveFormsModule,
    RouterLink,
    FilterButtonComponent,
    IconComponent,
    PaginationComponent,
    PullToRefreshComponent,
    SearchInputComponent,
    SideDrawerComponent,
    SortHeaderComponent,
    PlatformChipComponent,
  ],
  templateUrl: './platform-onboarding.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PlatformOnboardingComponent implements OnInit {
  private readonly platform = inject(PlatformService);

  protected readonly statusOptions: Option<number>[] = [
    { id: PLATFORM_STATUS.Active, label: 'Active' },
    { id: PLATFORM_STATUS.Trial, label: 'Trial' },
    { id: PLATFORM_STATUS.Suspended, label: 'Suspended' },
    { id: PLATFORM_STATUS.Cancelled, label: 'Cancelled' },
  ];
  protected readonly inviteOptions: Option<InviteState>[] = [
    { id: 'none', label: 'No invite' },
    { id: 'open', label: 'Open' },
    { id: 'accepted', label: 'Accepted' },
    { id: 'expired', label: 'Expired' },
    { id: 'revoked', label: 'Revoked' },
  ];

  protected readonly rows = signal<PlatformOnboardingRowDto[]>([]);
  protected readonly loading = signal(true);
  protected readonly refreshing = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly filtersOpen = signal(false);
  protected readonly stuckOnly = signal(false);
  protected readonly selectedInvites = signal<InviteState[]>([]);
  protected readonly selectedStatuses = signal<number[]>([]);
  protected readonly sortColumn = signal<SortColumn>('age');
  protected readonly sortDirection = signal<SortDirection>('desc');

  protected readonly search = new FormControl<string | null>('');
  protected readonly statusTone = statusTone;
  protected readonly inviteTone = inviteStateTone;

  private readonly query = toSignal(this.search.valueChanges, { initialValue: '' });

  protected readonly visible = computed(() => {
    const filtered = filterOnboardingRows(this.rows(), {
      query: this.query() ?? '',
      stuckOnly: this.stuckOnly(),
      inviteStates: this.selectedInvites(),
      statuses: this.selectedStatuses(),
    });
    const direction = this.sortDirection() === 'asc' ? 1 : -1;
    const column = this.sortColumn();

    return [...filtered].sort((a, b) => direction * this.compare(a, b, column));
  });
  protected readonly pager = new ClientPager(
    this.visible,
    'platform:onboarding',
    computed(() => [
      this.query(),
      this.stuckOnly(),
      this.selectedInvites(),
      this.selectedStatuses(),
      this.sortColumn(),
      this.sortDirection(),
    ]),
  );
  protected readonly activeFilterCount = computed(
    () =>
      (this.stuckOnly() ? 1 : 0) +
      (this.selectedInvites().length > 0 ? 1 : 0) +
      (this.selectedStatuses().length > 0 ? 1 : 0),
  );
  protected readonly stuckCount = computed(() => this.rows().filter((row) => row.stuck).length);

  public ngOnInit(): void {
    this.fetch();
  }

  protected refresh(): void {
    this.refreshing.set(true);
    this.fetch();
  }

  protected shopLink(row: PlatformOnboardingRowDto): string {
    return AppRoutes.PlatformShopById(row.tenantId);
  }

  protected inviteLabel(row: PlatformOnboardingRowDto): string {
    return inviteStateLabel(row.inviteState, row.inviteExpiresAt, (value) =>
      new Date(value).toLocaleDateString('en-PH', { month: 'short', day: 'numeric' }),
    );
  }

  protected toggleSort(column: SortColumn): void {
    if (this.sortColumn() === column) {
      this.sortDirection.set(this.sortDirection() === 'asc' ? 'desc' : 'asc');
      return;
    }

    this.sortColumn.set(column);
    this.sortDirection.set('asc');
  }

  protected toggleStuck(): void {
    this.stuckOnly.update((value) => !value);
  }

  protected isInviteSelected(state: InviteState): boolean {
    return this.selectedInvites().includes(state);
  }

  protected toggleInvite(state: InviteState): void {
    this.selectedInvites.update((current) =>
      current.includes(state) ? current.filter((s) => s !== state) : [...current, state],
    );
  }

  protected isStatusSelected(status: number): boolean {
    return this.selectedStatuses().includes(status);
  }

  protected toggleStatus(status: number): void {
    this.selectedStatuses.update((current) =>
      current.includes(status) ? current.filter((s) => s !== status) : [...current, status],
    );
  }

  protected clearFilters(): void {
    this.stuckOnly.set(false);
    this.selectedInvites.set([]);
    this.selectedStatuses.set([]);
  }

  protected inviteCount(state: InviteState): number {
    return this.rows().filter((row) => row.inviteState === state).length;
  }

  protected statusCount(status: number): number {
    return this.rows().filter((row) => row.status === status).length;
  }

  private fetch(): void {
    this.platform.getOnboarding().subscribe({
      next: (rows) => {
        this.rows.set(rows);
        this.error.set(null);
        this.loading.set(false);
        this.refreshing.set(false);
      },
      error: (err: unknown) => {
        this.error.set(PlatformService.messageOf(err, 'Could not load onboarding.'));
        this.loading.set(false);
        this.refreshing.set(false);
      },
    });
  }

  private compare(a: PlatformOnboardingRowDto, b: PlatformOnboardingRowDto, column: SortColumn): number {
    switch (column) {
      case 'status':
        return a.status - b.status;
      case 'progress':
        return a.percent - b.percent;
      case 'invite':
        return INVITE_ORDER[a.inviteState] - INVITE_ORDER[b.inviteState];
      case 'firstOrder':
        // Shops without a first order sort after every shop that has one.
        return (a.daysToFirstOrder ?? Number.MAX_SAFE_INTEGER) - (b.daysToFirstOrder ?? Number.MAX_SAFE_INTEGER);
      case 'age':
        return a.daysSinceCreated - b.daysSinceCreated;
      default:
        return a.name.localeCompare(b.name);
    }
  }
}
