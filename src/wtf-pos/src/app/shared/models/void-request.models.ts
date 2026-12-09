export enum VoidApprovalMode {
  Off = 0,
  Refunds = 1,
  RefundsAndCancels = 2,
}

export enum VoidRequestStatus {
  Open = 0,
  Approved = 1,
  Rejected = 2,
  Cancelled = 3,
  Expired = 4,
  Stale = 5,
}

export const VOID_REQUEST_STATUS_LABELS: Record<number, string> = {
  [VoidRequestStatus.Open]: 'Open',
  [VoidRequestStatus.Approved]: 'Approved',
  [VoidRequestStatus.Rejected]: 'Rejected',
  [VoidRequestStatus.Cancelled]: 'Cancelled',
  [VoidRequestStatus.Expired]: 'Expired',
  [VoidRequestStatus.Stale]: 'Changed',
};

export const VOID_APPROVAL_MODE_LABELS: Record<number, string> = {
  [VoidApprovalMode.Off]: 'Off',
  [VoidApprovalMode.Refunds]: 'Refunds',
  [VoidApprovalMode.RefundsAndCancels]: 'Refunds and cancels',
};

export interface VoidRequestLineDto {
  id: string;
  productName: string;
  quantity: number;
}

export interface VoidRequestDto {
  id: string;
  orderId: string;
  orderNumber: number;
  branchId: string;
  orderLabel?: string | null;
  branchName?: string | null;
  kind: number;
  reasonId?: number | null;
  reasonName: string;
  note?: string | null;
  notReturnedLineIds: string[];
  orderTotal: number;
  status: VoidRequestStatus | number;
  requestedBy: string;
  requestedByName: string;
  requestedAt: string;
  decidedBy?: string | null;
  decidedByName?: string | null;
  decidedAt?: string | null;
  decisionNote?: string | null;
  expiresAt: string;
  lines?: VoidRequestLineDto[] | null;
}

export interface VoidRequestFilter {
  status?: VoidRequestStatus | number | null;
  branchId?: string | null;
  page?: number;
  pageSize?: number;
  sort?: string;
  dir?: 'asc' | 'desc';
}

export interface VoidManagerApproval {
  username: string;
  password: string;
}

export interface VoidRequestBody {
  reasonId?: number | null;
  note?: string | null;
  notReturnedLineIds?: string[];
}

export class VoidApprovalError extends Error {
  public constructor(
    message: string,
    public readonly code: 'approval_required' | 'approval_invalid' | 'locked' | 'other',
    public readonly retryAfterSeconds: number | null = null,
  ) {
    super(message);
  }
}

export const VOID_KIND_CANCELLED = 1;
export const VOID_KIND_REFUNDED = 2;

export function voidNeedsApproval(
  mode: number | undefined,
  kind: 'cancel' | 'refund',
  canVoidDirectly: boolean,
): boolean {
  if (canVoidDirectly || !mode) {
    return false;
  }

  return kind === 'refund' ? mode >= VoidApprovalMode.Refunds : mode >= VoidApprovalMode.RefundsAndCancels;
}
