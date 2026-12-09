import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { CatalogCacheService } from '@core/services/catalog-cache.service';
import { ConnectivityService } from '@core/services/connectivity.service';
import { RefundReasonService } from '@core/services/refund-reason.service';
import { RefundReasonDto } from '@shared/models';
import { Observable, of, throwError } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';
import { RefundDialogKind, RefundOrderDialogComponent } from './refund-order-dialog';

function reason(overrides: Partial<RefundReasonDto>): RefundReasonDto {
  return {
    id: 1,
    name: 'Wrong order made',
    requiresNote: false,
    appliesTo: 3,
    sortOrder: 10,
    isActive: true,
    isSystem: false,
    ...overrides,
  };
}

const REASONS: RefundReasonDto[] = [
  reason({ id: 1, name: 'Wrong order made' }),
  reason({ id: 2, name: 'Other', requiresNote: true, isSystem: true, sortOrder: 90 }),
];

describe('RefundOrderDialogComponent', () => {
  let fixture: ComponentFixture<RefundOrderDialogComponent>;
  const online = signal(true);

  function setup(
    options: {
      kind?: RefundDialogKind;
      reasons$?: Observable<RefundReasonDto[]>;
      cached?: RefundReasonDto[];
      lines?: { id: string; name: string; quantity: number }[];
      defaults?: string[];
      busy?: boolean;
    } = {},
  ) {
    const getReasons = vi.fn(() => options.reasons$ ?? of(REASONS));
    TestBed.configureTestingModule({
      providers: [
        { provide: RefundReasonService, useValue: { getReasons } },
        { provide: CatalogCacheService, useValue: { refundReasons: () => options.cached ?? [] } },
        { provide: ConnectivityService, useValue: { isOnline: online.asReadonly() } },
      ],
    });
    fixture = TestBed.createComponent(RefundOrderDialogComponent);
    fixture.componentRef.setInput('kind', options.kind ?? 'refund');
    fixture.componentRef.setInput('orderNumberText', '#231');
    fixture.componentRef.setInput('totalAmount', 245.5);
    fixture.componentRef.setInput('tips', 10.1);
    fixture.componentRef.setInput('paymentMethodLabel', 'Cash');
    fixture.componentRef.setInput('lines', options.lines ?? []);
    fixture.componentRef.setInput('defaultNotReturnedLineIds', options.defaults ?? []);
    fixture.componentRef.setInput('isBusy', options.busy ?? false);
    fixture.detectChanges();
    const confirmed = vi.fn();
    const cancelled = vi.fn();
    fixture.componentInstance.confirmed.subscribe(confirmed);
    fixture.componentInstance.cancelled.subscribe(cancelled);
    return { getReasons, confirmed, cancelled };
  }

  const el = () => fixture.nativeElement as HTMLElement;
  const byId = <T extends HTMLElement>(id: string) =>
    el().querySelector(`[data-testid="${id}"]`) as T | null;
  const button = (label: string) =>
    [...el().querySelectorAll('button')].find((b) => b.textContent?.includes(label)) as
      | HTMLButtonElement
      | undefined;

  function choose(reasonId: string) {
    const select = byId<HTMLSelectElement>('refund-reason')!;
    select.value = reasonId;
    select.dispatchEvent(new Event('change'));
    fixture.detectChanges();
  }

  function type(value: string) {
    const note = byId<HTMLTextAreaElement>('refund-note')!;
    note.value = value;
    note.dispatchEvent(new Event('input'));
    fixture.detectChanges();
  }

  it('asks the API for the reasons that apply to a refund or a cancel', () => {
    const refund = setup({ kind: 'refund' });
    expect(refund.getReasons).toHaveBeenCalledWith(false, 2);
    TestBed.resetTestingModule();
    const cancel = setup({ kind: 'cancel' });
    expect(cancel.getReasons).toHaveBeenCalledWith(false, 1);
  });

  it('lists the reasons in the select', () => {
    setup();
    const names = [...el().querySelectorAll('select[data-testid="refund-reason"] option')].map(
      (o) => o.textContent?.trim(),
    );
    expect(names).toEqual(['Choose a reason', 'Wrong order made', 'Other']);
  });

  it('falls back to the saved reasons that apply when the server cannot be reached', () => {
    setup({
      reasons$: throwError(() => new Error('offline')),
      cached: [
        reason({ id: 5, name: 'Cancel only', appliesTo: 1 }),
        reason({ id: 6, name: 'Refund only', appliesTo: 2 }),
        reason({ id: 7, name: 'Off', appliesTo: 2, isActive: false }),
      ],
    });
    const names = [...el().querySelectorAll('select[data-testid="refund-reason"] option')].map(
      (o) => o.textContent?.trim(),
    );
    expect(names).toEqual(['Choose a reason', 'Refund only']);
  });

  it('requires a reason for a refund', () => {
    const { confirmed } = setup();
    button('Refund Order')!.click();
    fixture.detectChanges();

    expect(confirmed).not.toHaveBeenCalled();
    expect(byId('refund-reason-error')?.textContent).toContain('Choose a reason.');
    expect(byId('refund-reason')!.getAttribute('aria-invalid')).toBe('true');
  });

  it('lets a cancel go through without a reason', () => {
    const { confirmed } = setup({ kind: 'cancel' });
    expect(el().textContent).toContain('Reason (optional)');
    button('Cancel Order')!.click();

    expect(confirmed).toHaveBeenCalledWith({
      reasonId: null,
      note: null,
      notReturnedLineIds: [],
    });
  });

  it('asks for a note when the chosen reason needs one, and not otherwise', () => {
    const { confirmed } = setup();
    choose('1');
    expect(el().textContent).toContain('Note (optional)');
    button('Refund Order')!.click();
    expect(confirmed).toHaveBeenCalledTimes(1);

    choose('2');
    expect(el().textContent).toContain('Note (required)');
    button('Refund Order')!.click();
    fixture.detectChanges();
    expect(confirmed).toHaveBeenCalledTimes(1);
    expect(byId('refund-note-error')?.textContent).toContain('Write a note for this reason.');

    type('   ');
    button('Refund Order')!.click();
    expect(confirmed).toHaveBeenCalledTimes(1);

    type('  Customer was charged twice  ');
    button('Refund Order')!.click();
    expect(confirmed).toHaveBeenLastCalledWith({
      reasonId: 2,
      note: 'Customer was charged twice',
      notReturnedLineIds: [],
    });
  });

  it('shows what is given back, tips included, and how', () => {
    setup();
    expect(byId('refund-amount-line')?.textContent?.replace(/\s+/g, ' ').trim()).toBe(
      'Give back ₱255.60 by Cash',
    );
  });

  it('does not show an amount line for a cancel', () => {
    setup({ kind: 'cancel' });
    expect(byId('refund-amount-line')).toBeNull();
  });

  it('asks about the stock of each line and sends the ones not returned', () => {
    const { confirmed } = setup({
      lines: [
        { id: 'a', name: 'Latte', quantity: 2 },
        { id: 'b', name: 'Beans 250g', quantity: 1 },
      ],
      defaults: ['a'],
    });
    expect(byId('refund-stock')).not.toBeNull();
    const selects = el().querySelectorAll<HTMLSelectElement>('[data-testid="refund-stock"] select');
    expect(selects).toHaveLength(2);

    selects[1].value = 'made';
    selects[1].dispatchEvent(new Event('change'));
    selects[0].value = 'returned';
    selects[0].dispatchEvent(new Event('change'));
    choose('1');
    button('Refund Order')!.click();

    expect(confirmed).toHaveBeenCalledWith({
      reasonId: 1,
      note: null,
      notReturnedLineIds: ['b'],
    });
  });

  it('hides the stock question for a cancel', () => {
    setup({ kind: 'cancel', lines: [{ id: 'a', name: 'Latte', quantity: 1 }] });
    expect(byId('refund-stock')).toBeNull();
  });

  it('does not confirm while busy and shows the busy label', () => {
    const { confirmed } = setup({ busy: true });
    choose('1');
    fixture.componentInstance['submit']();
    expect(confirmed).not.toHaveBeenCalled();
    expect(el().textContent).toContain('Refunding...');
  });

  it('disables the confirm button and says why when offline', () => {
    online.set(false);
    setup();
    expect(button('Refund Order')!.disabled).toBe(true);
    expect(byId('refund-offline')?.textContent).toContain('Refunds need an internet connection');
    online.set(true);
  });

  it('closes from Keep Order', () => {
    const { cancelled } = setup();
    button('Keep Order')!.click();
    expect(cancelled).toHaveBeenCalledOnce();
  });
});
