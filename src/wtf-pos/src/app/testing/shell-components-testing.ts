import { signal } from '@angular/core';
import { Observable, Subject, of } from 'rxjs';
import { AuthService } from '@core/services/auth.service';
import { vi } from 'vitest';

export interface FakeMe {
  firstName: string;
  lastName: string;
  imageUrl?: string | null;
}

/** Fakes for the services consumed by the header and sidebar shell components. */
export function createShellFakes(me: Observable<FakeMe> = of({ firstName: 'Jane', lastName: 'Doe' })) {
  const meRefresh$ = new Subject<void>();
  const permissions: Record<string, boolean> = {};
  const can = (name: string) => () => permissions[name] ?? true;

  // The envelope in the header and sidebar listens through this; the shell tests do not need real chat data.
  const inbox = {
    start: vi.fn(),
    stop: vi.fn(),
    refresh: vi.fn(),
    unreadConversations: signal(0),
    items: signal([]),
    isLoading: signal(false),
  };

  const auth = {
    permissionsVersion: signal(1),
    meRefresh$: meRefresh$.asObservable(),
    getMe: vi.fn(() => me),
    homeRoute: () => AuthService.prototype.homeRoute.call(auth),
    getCurrentRoleLabel: vi.fn(() => 'Admin'),
    logout: vi.fn(),
    canAccessAuditLogs: can('canAccessAuditLogs'),
    canAccessReports: can('canAccessReports'),
    canAccessSchemaScriptHistory: can('canAccessSchemaScriptHistory'),
    canReadCustomers: can('canReadCustomers'),
    canReadInventory: can('canReadInventory'),
    canReadItems: can('canReadItems'),
    canReadManagement: can('canReadManagement'),
    canOpenManagementMenu: can('canOpenManagementMenu'),
    canOpenSetup: can('canOpenSetup'),
    canReadOrders: can('canReadOrders'),
    canReadKitchen: () => permissions['canReadKitchen'] ?? false,
    canReadProducts: can('canReadProducts'),
    canReadPromotions: can('canReadPromotions'),
    canReadStockMovements: can('canReadStockMovements'),
    canReadPurchasing: can('canReadPurchasing'),
    canReadChat: can('canReadChat'),
    canReadUsers: can('canReadUsers'),
    canWriteOrders: can('canWriteOrders'),
    canManageWasteReasons: can('canManageWasteReasons'),
    canManageSubscription: can('canManageSubscription'),
    canManageBrand: can('canManageBrand'),
    canManageRoles: can('canManageRoles'),
    canReadExpenses: can('canReadExpenses'),
    canReadBranches: can('canReadBranches'),
    canManageBranches: can('canManageBranches'),
    canReviewStockWaste: can('canReviewStockWaste'),
    canWriteStockWaste: can('canWriteStockWaste'),
  };

  const imageCache = {
    cacheUrl: vi.fn().mockResolvedValue(undefined),
    resolveUrl: vi.fn((url: string) => Promise.resolve(`resolved:${url}`)),
  };

  const connectivity = { isOnline: signal(true), showReconnected: signal(false) };

  return { auth, imageCache, connectivity, meRefresh$, permissions, inbox };
}

/** Lets pending promise continuations (async subscribe handlers) run. */
export async function flushAsync(): Promise<void> {
  await new Promise<void>((resolve) => setTimeout(resolve, 0));
}
