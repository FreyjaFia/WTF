import { Component, computed, DestroyRef, inject, OnInit, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Router, RouterLink } from '@angular/router';
import { AlertService, NotificationService } from '@core/services';
import { BranchService } from '@core/services/branch.service';
import { ScrollLoaderComponent, SideDrawerComponent } from '@shared/components';
import { AppRoutes } from '@shared/constants/app-routes';
import { FilterButtonComponent } from '@shared/components/filter-button/filter-button';
import { IconComponent } from '@shared/components/icons/icon/icon';
import { NOTIFICATION_KIND_LABELS, NotificationDto } from '@shared/models';
import {
  notificationIcon,
  reminderText,
  severityStyle,
  shortAgo,
} from '@shared/utils/notification-display';

const PAGE_SIZE = 25;

interface KindFilter {
  kind: string | null;
  label: string;
}

@Component({
  selector: 'app-notifications',
  imports: [FilterButtonComponent, IconComponent, RouterLink, ScrollLoaderComponent, SideDrawerComponent],
  templateUrl: './notifications.html',
  host: { class: 'flex-1 min-h-0' },
})
export class NotificationsComponent implements OnInit {
  private readonly service = inject(NotificationService);
  private readonly alertService = inject(AlertService);
  private readonly router = inject(Router);
  private readonly branchService = inject(BranchService);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly alertsRoute = AppRoutes.Alerts;
  protected readonly items = signal<NotificationDto[]>([]);
  protected readonly totalCount = signal(0);
  protected readonly isLoading = signal(false);
  protected readonly isLoadingMore = signal(false);
  protected readonly loadMoreFailed = signal(false);
  protected readonly isMarking = signal(false);
  protected readonly kind = signal<string | null>(null);
  protected readonly unreadOnly = signal(false);
  protected readonly isFiltersOpen = signal(false);
  protected readonly activeFilterCount = computed(
    () => (this.kind() !== null ? 1 : 0) + (this.unreadOnly() ? 1 : 0),
  );
  protected readonly unread = this.service.unread;
  protected readonly canLoadMore = computed(() => this.items().length < this.totalCount());
  protected readonly kindFilters = computed<KindFilter[]>(() => {
    const kinds = new Set<string>([
      ...Object.keys(NOTIFICATION_KIND_LABELS),
      ...Object.keys(this.service.unreadByKind()),
    ]);
    return [
      { kind: null, label: 'All' },
      ...[...kinds].map((kind) => ({ kind, label: NOTIFICATION_KIND_LABELS[kind] ?? kind })),
    ];
  });
  protected readonly icon = notificationIcon;
  protected readonly style = severityStyle;
  // Read by the template, so a row's age only changes between change-detection passes, never during one.
  private readonly now = signal(Date.now());
  protected readonly reminder = reminderText;

  public ngOnInit(): void {
    this.service.start();
    const clock = setInterval(() => this.now.set(Date.now()), 30_000);
    this.destroyRef.onDestroy(() => clearInterval(clock));
    this.destroyRef.onDestroy(() => this.service.stop());
    // The page stays current: a new notification, or one read on another device, reloads the list.
    this.service.changed.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => this.load(true));
    this.load(true);
  }

  protected ago(iso: string): string {
    return shortAgo(iso, this.now());
  }

  protected unreadOf(kind: string | null): number {
    return kind === null ? this.unread() : (this.service.unreadByKind()[kind] ?? 0);
  }

  protected openFilters(): void {
    this.isFiltersOpen.set(true);
  }

  protected closeFilters(): void {
    this.isFiltersOpen.set(false);
  }

  protected selectKind(kind: string | null): void {
    this.kind.set(kind);
    this.load(true);
  }

  protected clearFilters(): void {
    this.kind.set(null);
    this.unreadOnly.set(false);
    this.load(true);
  }

  protected toggleUnreadOnly(): void {
    this.unreadOnly.update((value) => !value);
    this.load(true);
  }

  protected load(reset: boolean): void {
    if (!reset && (this.isLoadingMore() || !this.canLoadMore())) {
      return;
    }

    const page = reset ? 1 : Math.floor(this.items().length / PAGE_SIZE) + 1;
    this.isLoading.set(reset ? this.items().length === 0 : false);
    this.isLoadingMore.set(!reset);
    this.loadMoreFailed.set(false);
    this.service
      .list({ kind: this.kind(), unreadOnly: this.unreadOnly(), page, pageSize: PAGE_SIZE })
      .subscribe({
        next: (result) => {
          this.items.set(reset ? result.items : this.appended(result.items));
          this.totalCount.set(result.totalCount);
          this.isLoading.set(false);
          this.isLoadingMore.set(false);
        },
        error: (err) => {
          this.alertService.error(err.message);
          this.loadMoreFailed.set(!reset);
          this.isLoading.set(false);
          this.isLoadingMore.set(false);
        },
      });
  }

  protected markAllRead(): void {
    if (this.isMarking() || this.unread() === 0) {
      return;
    }

    this.isMarking.set(true);
    this.service.markRead({ kind: this.kind() ?? undefined }).subscribe({
      next: () => {
        this.items.update((list) => list.map((n) => ({ ...n, isRead: true })));
        this.isMarking.set(false);
        if (this.unreadOnly()) {
          this.load(true);
        }
      },
      error: (err) => {
        this.alertService.error(err.message);
        this.isMarking.set(false);
      },
    });
  }

  protected open(item: NotificationDto): void {
    if (!item.isRead) {
      this.items.update((list) => list.map((n) => (n.id === item.id ? { ...n, isRead: true } : n)));
      this.service.markRead({ ids: [item.id] }).subscribe({ error: () => undefined });
    }

    if (this.branchService.switchForRecord(item.branchId)) {
      return;
    }

    if (item.path) {
      void this.router.navigateByUrl(item.path);
    }
  }

  private appended(next: NotificationDto[]): NotificationDto[] {
    const seen = new Set(this.items().map((item) => item.id));
    return [...this.items(), ...next.filter((item) => !seen.has(item.id))];
  }
}
