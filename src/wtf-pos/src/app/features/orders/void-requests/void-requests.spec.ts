import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, Router } from '@angular/router';
import { fakeAlert, internals } from '@app/testing/management-spec-helpers';
import {
  AlertService,
  AuthService,
  BranchService,
  ConnectivityService,
  ModalStackService,
  NeedsAttentionService,
  VoidRequestService,
} from '@core/services';
import { AppRoutes } from '@shared/constants/app-routes';
import { VoidRequestDto, VoidRequestStatus } from '@shared/models';
import { of, throwError } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { VoidRequests } from './void-requests';

function request(overrides: Partial<VoidRequestDto> = {}): VoidRequestDto {
  return {
    id: 'r1',
    orderId: 'o1',
    orderNumber: 231,
    branchId: 'b1',
    branchName: 'Main',
    kind: 2,
    reasonId: 1,
    reasonName: 'Wrong order made',
    note: null,
    notReturnedLineIds: [],
    orderTotal: 245.5,
    status: VoidRequestStatus.Open,
    requestedBy: 'cashier-1',
    requestedByName: 'Ana Reyes',
    requestedAt: '2026-12-09T02:00:00Z',
    expiresAt: '2026-12-09T14:00:00Z',
    ...overrides,
  };
}

describe('VoidRequests', () => {
  let service: {
    getRequests: ReturnType<typeof vi.fn>;
    getRequest: ReturnType<typeof vi.fn>;
    approve: ReturnType<typeof vi.fn>;
    reject: ReturnType<typeof vi.fn>;
    cancel: ReturnType<typeof vi.fn>;
  };
  let alerts: ReturnType<typeof fakeAlert>;
  let canApprove: boolean;
  let online: ReturnType<typeof signal<boolean>>;
  let router: { navigate: ReturnType<typeof vi.fn>; navigateByUrl: ReturnType<typeof vi.fn> };
  let switchForRecord: ReturnType<typeof vi.fn>;
  let queryParams: Record<string, string>;

  const rows = [
    request({ id: 'a', orderNumber: 3, orderTotal: 100, requestedByName: 'Ben', requestedBy: 'u-ben', requestedAt: '2026-12-09T03:00:00Z', reasonName: 'Spilled or dropped' }),
    request({ id: 'b', orderNumber: 1, orderTotal: 50.5, requestedByName: 'Ana Reyes', requestedAt: '2026-12-09T01:00:00Z' }),
    request({ id: 'c', orderNumber: 2, orderTotal: 75, requestedByName: 'Cy', requestedBy: 'u-cy', requestedAt: '2026-12-09T02:00:00Z', reasonName: 'Other', note: 'Left before it was ready' }),
  ];

  interface Page {
    sortedRequests: () => VoidRequestDto[];
    toggleSort: (column: 'order' | 'reason' | 'requester' | 'age' | 'amount') => void;
    sortDirection: () => string;
    search: { set: (value: string) => void };
    activeFilterCount: () => number;
    openCount: () => number;
    selected: () => VoidRequestDto | null;
    openRequest: (request: VoidRequestDto) => void;
    approveSelected: () => void;
    startReject: () => void;
    decisionNote: { set: (value: string) => void };
    rejectSelected: () => void;
    cancelSelected: () => void;
    setStatus: (value: string | number) => void;
    setRequester: (id: string) => void;
    canDecide: (request: VoidRequestDto) => boolean;
    canCancel: (request: VoidRequestDto) => boolean;
    openOrder: (request: VoidRequestDto) => void;
  }

  function open(): { fixture: ReturnType<typeof TestBed.createComponent<VoidRequests>>; page: Page } {
    TestBed.configureTestingModule({
      providers: [
        { provide: VoidRequestService, useValue: service },
        { provide: AlertService, useValue: alerts },
        { provide: AuthService, useValue: { canApproveVoids: () => canApprove } },
        { provide: ModalStackService, useValue: { push: vi.fn(() => 1), remove: vi.fn() } },
        { provide: ConnectivityService, useValue: { isOnline: online.asReadonly() } },
        { provide: NeedsAttentionService, useValue: { refresh: vi.fn() } },
        {
          provide: BranchService,
          useValue: {
            isMultiBranch: () => false,
            isAllSelected: () => false,
            switchForRecord,
          },
        },
        { provide: Router, useValue: router },
        { provide: ActivatedRoute, useValue: { snapshot: { queryParamMap: convertToParamMap(queryParams) } } },
      ],
    });
    const fixture = TestBed.createComponent(VoidRequests);
    fixture.detectChanges();
    return { fixture, page: internals(fixture.componentInstance) as unknown as Page };
  }

  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    canApprove = true;
    online = signal(true);
    queryParams = {};
    switchForRecord = vi.fn(() => false);
    router = { navigate: vi.fn(), navigateByUrl: vi.fn() };
    alerts = fakeAlert();
    service = {
      getRequests: vi.fn(() => of({ items: rows, page: 1, pageSize: 100, totalCount: rows.length })),
      getRequest: vi.fn(() => of(rows[0])),
      approve: vi.fn(() => of(request({ status: VoidRequestStatus.Approved }))),
      reject: vi.fn(() => of(request({ status: VoidRequestStatus.Rejected }))),
      cancel: vi.fn(() => of(request({ status: VoidRequestStatus.Cancelled }))),
    };
  });

  it('asks for the open requests first and lists them oldest first', () => {
    const { page } = open();

    expect(service.getRequests).toHaveBeenCalledWith({ status: VoidRequestStatus.Open, page: 1, pageSize: 100 });
    expect(page.sortedRequests().map((r) => r.id)).toEqual(['b', 'c', 'a']);
    expect(page.openCount()).toBe(3);
  });

  it('sorts by a column and flips the direction on a second press', () => {
    const { page } = open();

    page.toggleSort('amount');
    expect(page.sortedRequests().map((r) => r.orderTotal)).toEqual([50.5, 75, 100]);
    page.toggleSort('amount');
    expect(page.sortDirection()).toBe('desc');
    expect(page.sortedRequests().map((r) => r.orderTotal)).toEqual([100, 75, 50.5]);
  });

  it('searches by order number, person, reason and shows empty when nothing matches', () => {
    const { page, fixture } = open();

    page.search.set('#2');
    expect(page.sortedRequests().map((r) => r.id)).toEqual(['c']);
    page.search.set('spilled');
    expect(page.sortedRequests().map((r) => r.id)).toEqual(['a']);
    page.search.set('zzz');
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('[data-testid="void-empty"]')).toBeTruthy();
  });

  it('filters by who asked and counts the active filters', () => {
    const { page } = open();

    page.setRequester('u-ben');
    expect(page.sortedRequests().map((r) => r.id)).toEqual(['a']);
    expect(page.activeFilterCount()).toBe(1);
    page.setStatus(VoidRequestStatus.Approved);
    expect(service.getRequests).toHaveBeenLastCalledWith({ status: VoidRequestStatus.Approved, page: 1, pageSize: 100 });
    expect(page.activeFilterCount()).toBe(2);
    page.setStatus('all');
    expect(service.getRequests).toHaveBeenLastCalledWith({ status: null, page: 1, pageSize: 100 });
  });

  it('lets an approver approve and reloads the list', () => {
    const { page } = open();

    page.openRequest(rows[0]);
    expect(page.canDecide(rows[0])).toBe(true);
    page.approveSelected();

    expect(service.approve).toHaveBeenCalledWith('a');
    expect(alerts.success).toHaveBeenCalled();
    expect(page.selected()).toBeNull();
    expect(service.getRequests).toHaveBeenCalledTimes(2);
  });

  it('needs a short reason before rejecting and then sends it', () => {
    const { page } = open();

    page.openRequest(rows[0]);
    page.startReject();
    page.rejectSelected();
    expect(service.reject).not.toHaveBeenCalled();

    page.decisionNote.set('  Take it back to the kitchen  ');
    page.rejectSelected();
    expect(service.reject).toHaveBeenCalledWith('a', 'Take it back to the kitchen');
  });

  it('shows the server message when the order changed and keeps the list fresh', () => {
    service.approve = vi.fn(() => throwError(() => new Error('This order changed. Ask again.')));
    const { page } = open();

    page.openRequest(rows[0]);
    page.approveSelected();

    expect(alerts.error).toHaveBeenCalledWith('This order changed. Ask again.');
    expect(page.selected()).toBeNull();
  });

  it('offers neither a decision nor a cancel to someone who is not an approver or the requester', () => {
    canApprove = false;
    const { page } = open();

    expect(page.canDecide(rows[0])).toBe(false);
    expect(page.canCancel(rows[0])).toBe(false);
  });

  it('disables the decision buttons while offline and says why', () => {
    online.set(false);
    const { page, fixture } = open();

    page.openRequest(rows[0]);
    fixture.detectChanges();

    const text = fixture.nativeElement.ownerDocument.body.textContent as string;
    expect(text).toContain('Deciding needs an internet connection.');
    const approve = fixture.nativeElement.ownerDocument.querySelector('[data-testid="void-approve"]') as HTMLButtonElement | null;
    expect(approve?.disabled ?? true).toBe(true);
  });

  it('opens the request named in the link and switches branch first when it is in another one', () => {
    queryParams = { request: 'a' };
    switchForRecord = vi.fn(() => true);
    const { page } = open();

    expect(service.getRequest).toHaveBeenCalledWith('a');
    expect(switchForRecord).toHaveBeenCalledWith('b1');
    expect(page.selected()).toBeNull();
  });

  it('opens the request named in the link on this branch', () => {
    queryParams = { request: 'a' };
    const { page } = open();

    expect(page.selected()?.id).toBe('a');
  });

  it('opens the order from the dialog', () => {
    const { page } = open();

    page.openOrder(rows[0]);
    expect(router.navigateByUrl).toHaveBeenCalledWith(AppRoutes.OrderDetailsById('o1'));
  });
});
