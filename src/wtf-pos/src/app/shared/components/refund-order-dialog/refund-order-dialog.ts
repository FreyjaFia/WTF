import { DecimalPipe } from '@angular/common';
import { Component, computed, inject, input, OnInit, output, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormControl, FormGroup, ReactiveFormsModule } from '@angular/forms';
import { CatalogCacheService } from '@core/services/catalog-cache.service';
import { ConnectivityService } from '@core/services/connectivity.service';
import { RefundReasonService } from '@core/services/refund-reason.service';
import { addMoney } from '@shared/calculations';
import { ConfirmDialogComponent } from '@shared/components/confirm-dialog/confirm-dialog';
import { RefundAppliesTo, RefundReasonDto, VoidOrderRequest } from '@shared/models';

export type RefundDialogKind = 'cancel' | 'refund';

export interface RefundDialogLine {
  id: string;
  name: string;
  quantity: number;
}

export const MAX_REFUND_NOTE_LENGTH = 500;

@Component({
  selector: 'app-refund-order-dialog',
  imports: [DecimalPipe, ReactiveFormsModule, ConfirmDialogComponent],
  templateUrl: './refund-order-dialog.html',
  host: { class: 'contents' },
})
export class RefundOrderDialogComponent implements OnInit {
  private readonly reasonService = inject(RefundReasonService);
  private readonly catalogCache = inject(CatalogCacheService);
  private readonly connectivity = inject(ConnectivityService);

  public readonly kind = input.required<RefundDialogKind>();
  public readonly orderNumberText = input.required<string>();
  public readonly totalAmount = input(0);
  public readonly tips = input(0);
  public readonly paymentMethodLabel = input<string | null>(null);
  public readonly lines = input<readonly RefundDialogLine[]>([]);
  public readonly defaultNotReturnedLineIds = input<readonly string[]>([]);
  public readonly isBusy = input(false);

  public readonly confirmed = output<VoidOrderRequest>();
  public readonly cancelled = output<void>();

  protected readonly maxNoteLength = MAX_REFUND_NOTE_LENGTH;
  protected readonly reasons = signal<RefundReasonDto[]>([]);
  protected readonly isLoadingReasons = signal(true);
  protected readonly notReturned = signal<ReadonlySet<string>>(new Set());
  protected readonly submitted = signal(false);
  protected readonly isOnline = this.connectivity.isOnline;

  protected readonly form = new FormGroup({
    reasonId: new FormControl<string>('', { nonNullable: true }),
    note: new FormControl<string>('', { nonNullable: true }),
  });

  private readonly reasonId = toSignal(this.form.controls.reasonId.valueChanges, {
    initialValue: '',
  });
  private readonly note = toSignal(this.form.controls.note.valueChanges, { initialValue: '' });

  protected readonly isRefund = computed(() => this.kind() === 'refund');
  protected readonly heading = computed(() => (this.isRefund() ? 'Refund Order?' : 'Cancel Order?'));
  protected readonly confirmLabel = computed(() =>
    this.isRefund() ? 'Refund Order' : 'Cancel Order',
  );
  protected readonly busyLabel = computed(() => (this.isRefund() ? 'Refunding...' : 'Cancelling...'));
  protected readonly giveBack = computed(() => addMoney(this.totalAmount(), this.tips()));
  protected readonly selectedReason = computed<RefundReasonDto | null>(() => {
    const id = Number(this.reasonId());
    return this.reasons().find((reason) => reason.id === id) ?? null;
  });
  protected readonly reasonError = computed(() =>
    this.submitted() && this.isRefund() && !this.selectedReason() ? 'Choose a reason.' : null,
  );
  protected readonly noteError = computed(() =>
    this.submitted() && this.selectedReason()?.requiresNote && !this.note().trim()
      ? 'Write a note for this reason.'
      : null,
  );

  public ngOnInit(): void {
    this.notReturned.set(new Set(this.defaultNotReturnedLineIds()));
    const appliesTo = this.isRefund() ? RefundAppliesTo.Refund : RefundAppliesTo.Cancel;
    this.reasonService.getReasons(false, appliesTo).subscribe({
      next: (reasons) => {
        this.reasons.set(reasons);
        this.isLoadingReasons.set(false);
      },
      error: () => {
        this.reasons.set(
          this.catalogCache
            .refundReasons()
            .filter((reason) => reason.isActive && (reason.appliesTo & appliesTo) !== 0),
        );
        this.isLoadingReasons.set(false);
      },
    });
  }

  protected isLineReturned(lineId: string): boolean {
    return !this.notReturned().has(lineId);
  }

  protected setLineReturned(lineId: string, returned: boolean): void {
    const next = new Set(this.notReturned());
    if (returned) {
      next.delete(lineId);
    } else {
      next.add(lineId);
    }

    this.notReturned.set(next);
  }

  protected submit(): void {
    if (this.isBusy()) {
      return;
    }

    this.submitted.set(true);
    if (this.reasonError() || this.noteError()) {
      return;
    }

    const reason = this.selectedReason();
    this.confirmed.emit({
      reasonId: reason?.id ?? null,
      note: this.note().trim() || null,
      notReturnedLineIds: this.isRefund() ? [...this.notReturned()] : [],
    });
  }
}
