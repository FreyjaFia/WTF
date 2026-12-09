export enum RefundAppliesTo {
  Cancel = 1,
  Refund = 2,
  Both = 3,
}

export const REFUND_APPLIES_TO_LABELS: Record<number, string> = {
  [RefundAppliesTo.Cancel]: 'Cancels',
  [RefundAppliesTo.Refund]: 'Refunds',
  [RefundAppliesTo.Both]: 'Cancels and refunds',
};

export interface RefundReasonDto {
  id: number;
  name: string;
  requiresNote: boolean;
  appliesTo: RefundAppliesTo | number;
  sortOrder: number;
  isActive: boolean;
  isSystem: boolean;
}

export interface SaveRefundReasonDto {
  name: string;
  requiresNote: boolean;
  appliesTo: RefundAppliesTo | number;
  sortOrder: number;
}

export interface VoidOrderRequest {
  reasonId?: number | null;
  note?: string | null;
  notReturnedLineIds?: string[];
  approval?: { username: string; password: string } | null;
}

export interface OrderRefundDto {
  kind: number;
  reasonId?: number | null;
  reasonName: string;
  note?: string | null;
  amount?: number | null;
  tipsAmount?: number | null;
  paymentMethod?: string | null;
  linesNotReturned: number;
  requestedByName: string;
  approvedByName?: string | null;
  requestedAt: string;
  approvedAt?: string | null;
  approvalMode: number;
}

export interface VoidReasonSummaryRowDto {
  reasonName: string;
  count: number;
  amount: number;
}
