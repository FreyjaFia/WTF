import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { AuthService, CatalogCacheService, NeedsAttentionService } from '@core/services';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NeedsAttention } from './needs-attention';

describe('NeedsAttention tabs', () => {
  let approve: boolean;
  let override: boolean;
  let mode: number;
  let voidRequests: ReturnType<typeof signal<number>>;

  function render(): HTMLElement {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        {
          provide: AuthService,
          useValue: {
            canWriteOrders: () => true,
            canOverrideOrders: () => override,
            canApproveVoids: () => approve,
          },
        },
        { provide: CatalogCacheService, useValue: { shopSettings: () => ({ voidApprovalMode: mode }) } },
        {
          provide: NeedsAttentionService,
          useValue: {
            start: vi.fn(),
            stop: vi.fn(),
            awaiting: () => 1,
            held: () => 2,
            unsynced: () => 3,
            voidRequests,
          },
        },
      ],
    });
    const fixture = TestBed.createComponent(NeedsAttention);
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  const tab = (el: HTMLElement, id: string) => el.querySelector(`[data-testid="attention-tab-${id}"]`);

  beforeEach(() => {
    approve = false;
    override = false;
    mode = 0;
    voidRequests = signal(0);
  });

  it('hides the void requests tab while approval is off and the person cannot approve', () => {
    expect(tab(render(), 'void-requests')).toBeNull();
  });

  it('shows it, last, with the count, for an approver', () => {
    approve = true;
    override = true;
    voidRequests.set(4);
    const el = render();

    const ids = [...el.querySelectorAll('[data-testid^="attention-tab-"]')].map((a) =>
      a.getAttribute('data-testid'),
    );
    expect(ids.at(-1)).toBe('attention-tab-void-requests');
    expect(tab(el, 'void-requests')?.textContent).toContain('4');
  });

  it('shows it without a count to a cashier when the shop asks for approval', () => {
    mode = 1;
    const el = render();

    expect(tab(el, 'void-requests')).toBeTruthy();
    expect(tab(el, 'void-requests')?.querySelector('.bg-amber-500')).toBeNull();
  });
});
