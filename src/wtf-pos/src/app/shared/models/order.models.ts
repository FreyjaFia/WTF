import type { OrderRefundDto } from './refund.models';
import type { VoidRequestDto } from './void-request.models';

export enum OrderStatusEnum {
  All = 0,
  Pending = 1,
  Completed = 2,
  Cancelled = 3,
  Refunded = 4,
  /** Placed by a customer through their ordering link and waiting for staff to accept or reject it. */
  PendingApproval = 5,
  /** An order sold offline whose prices or menu changed before it synced: an Admin approves or rejects it. */
  PendingReview = 6,
}

/** Where an order came from. */
export enum OrderSourceEnum {
  Pos = 0,
  CustomerLink = 1,
}

/** How a customer link order is handed over. */
export enum FulfillmentTypeEnum {
  Pickup = 0,
  Delivery = 1,
}

export enum PaymentMethodEnum {
  Cash = 1,
  GCash = 2,
}

export enum SeniorPwdTypeEnum {
  Senior = 1,
  Pwd = 2,
}

export const SENIOR_PWD_TYPE_LABELS: Record<SeniorPwdTypeEnum, string> = {
  [SeniorPwdTypeEnum.Senior]: 'Senior',
  [SeniorPwdTypeEnum.Pwd]: 'PWD',
};

/** One person who gets the Senior / PWD discount; the lines they cover point at them by position. */
export interface SeniorPwdPersonRequestDto {
  type: SeniorPwdTypeEnum;
  idNumber: string;
  customerName: string;
  idChecked?: boolean;
}

export interface SeniorPwdPersonDto {
  id: string;
  type: SeniorPwdTypeEnum;
  idNumber: string;
  customerName: string;
  coveredAmount: number;
  vatExemptAmount: number;
  discountAmount: number;
}

export interface SeniorPwdIdCheckDto {
  usedToday: boolean;
  lastOrderNumber?: number | null;
}

export interface OrderItemRequestDto {
  productId: string;
  quantity: number;
  addOns: OrderItemRequestDto[];
  specialInstructions?: string | null;
  bundlePromotionId?: string | null;
  /** Offline orders only: the unit price the customer was quoted, so the server can tell when it changed. */
  quotedPrice?: number | null;
  quotedOriginalPrice?: number | null;
  quotedPromoLabel?: string | null;
  /** Offline orders only: the discount promotion that priced the line, so the shop counts its use. */
  discountPromotionId?: string | null;
  /** Position in the order's `seniorPwdPersons` of the person this line is covered for. */
  seniorPwdPersonIndex?: number | null;
}

export interface OrderBundlePromotionRequestDto {
  promotionId: string;
  quantity: number;
  quotedUnitPrice?: number | null;
}

export interface OrderItemDto {
  id: string;
  productId: string;
  productName: string;
  quantity: number;
  price?: number | null;
  addOns: OrderItemDto[];
  specialInstructions?: string | null;
  bundlePromotionId?: string | null;
  /** Unit price before a discounted-product promotion; null for orders saved before it was captured. */
  originalPrice?: number | null;
  /** Label of the promotion applied to the line when its price was saved. */
  promoLabel?: string | null;
  /** The limited discount this line holds a use of while the order waits (its price is not saved yet). */
  discountPromotionId?: string | null;
  seniorPwdPersonId?: string | null;
  seniorPwdVatExempt?: number | null;
  seniorPwdDiscount?: number | null;
}

export interface OrderBundlePromotionDto {
  promotionId: string;
  promotionName: string;
  quantity: number;
  unitPrice: number;
}

export interface OrderDto {
  id: string;
  orderNumber: number;
  branchId?: string | null;
  branchCode?: string | null;
  createdAt: string;
  createdBy: string;
  updatedAt?: string | null;
  updatedBy?: string | null;
  items: OrderItemDto[];
  customerId?: string | null;
  status: OrderStatusEnum;
  paymentMethod?: PaymentMethodEnum | null;
  amountReceived?: number | null;
  changeAmount?: number | null;
  tips?: number | null;
  specialInstructions?: string | null;
  note?: string | null;
  totalAmount: number;
  customerName?: string | null;
  customerAddress?: string | null;
  bundlePromotions?: OrderBundlePromotionDto[] | null;
  overrideReason?: string | null;
  overriddenAt?: string | null;
  /** POS unless the customer placed the order through their ordering link. */
  source?: OrderSourceEnum;
  fulfillmentType?: FulfillmentTypeEnum | null;
  deliveryAddress?: string | null;
  contactNumber?: string | null;
  /** Why staff rejected a customer link order. */
  rejectionReason?: string | null;
  /** When staff accepted a customer link order. */
  acceptedAt?: string | null;
  /** When staff marked a customer link order ready for pickup or delivery. */
  readyAt?: string | null;
  /** Why an offline order is held for an Admin, one reason per line. */
  reviewReasons?: string | null;
  /** The total the customer was quoted when the order was sold offline. */
  quotedTotal?: number | null;
  offlineLocalId?: string | null;
  /** Set when the sale took an item below zero or low: shown to the cashier once, not stored on the order. */
  stockWarnings?: string[] | null;
  /** The lines whose product took stock, so a refund only asks what happens to those. */
  stockLineIds?: string[] | null;
  seniorPwdPersons?: SeniorPwdPersonDto[] | null;
  /** The structured reasons: a Hold needs an Admin's decision, a Note was saved and is only informational. */
  reviewDetails?: OrderReviewReasonDto[] | null;
  /** A held offline order that has waited past the aged-after days. */
  isAged?: boolean;
  heldDays?: number | null;
  /** 0 new, 1 preparing, 2 ready, 3 served. Null when the kitchen board does not track this order. */
  kitchenStatus?: number | null;
  refund?: OrderRefundDto | null;
  openVoidRequest?: VoidRequestDto | null;
}

export type HeldRejectStockOutcome = 'none' | 'waste';

export type ReviewSeverity = 'Hold' | 'Note';

export interface OrderReviewReasonDto {
  code: string;
  severity: ReviewSeverity;
  text: string;
  lineIndex?: number | null;
  expectedValue?: string | null;
  quotedValue?: string | null;
}

export interface OrderHistoryDto {
  id: string;
  orderNumber: number;
  createdAt: string;
  createdBy: string;
  updatedAt?: string | null;
  updatedBy?: string | null;
  customerId?: string | null;
  status: OrderStatusEnum;
  paymentMethod?: PaymentMethodEnum | null;
  amountReceived?: number | null;
  changeAmount?: number | null;
  tips?: number | null;
  specialInstructions?: string | null;
  note?: string | null;
  totalAmount: number;
  customerName?: string | null;
}

export interface CreateOrderCommand {
  customerId?: string | null;
  /** Offline sync only: the branch the sale was made in. The order endpoint ignores it. */
  branchId?: string | null;
  /** Offline orders only: the queue number plus the device, so a sync that is sent twice saves the order once. */
  offlineLocalId?: string | null;
  items: OrderItemRequestDto[];
  bundlePromotions?: OrderBundlePromotionRequestDto[];
  specialInstructions?: string | null;
  status: OrderStatusEnum;
  paymentMethod?: PaymentMethodEnum | null;
  amountReceived?: number | null;
  changeAmount?: number | null;
  tips?: number | null;
  createdAt?: string | null;
  note?: string | null;
  /** The total the register showed. The server refuses a finished sale whose total came out different. */
  expectedTotal?: number | null;
  seniorPwdPersons?: SeniorPwdPersonRequestDto[];
  customerAddress?: string | null;
  /** Offline orders only: when the device last updated its catalog. The server judges the sale against what changed after it. */
  catalogSyncedAt?: string | null;
}

/** One reason an offline order was held (needs a decision) or saved with a note (informational). */
export interface OfflineReasonDto {
  code: string;
  severity: 'Hold' | 'Note';
  text: string;
}

/** What the server did with one offline order. */
export interface OfflineSyncResultDto {
  offlineLocalId: string | null;
  orderId: string | null;
  orderNumber: number | null;
  status: OrderStatusEnum | null;
  reasons: string[];
  reasonDetails?: OfflineReasonDto[];
  error: string | null;
  stockWarnings?: string[] | null;
}

export interface UpdateOrderCommand {
  id: string;
  customerId?: string | null;
  items: OrderItemRequestDto[];
  bundlePromotions?: OrderBundlePromotionRequestDto[];
  specialInstructions?: string | null;
  status: OrderStatusEnum;
  paymentMethod?: PaymentMethodEnum | null;
  amountReceived?: number | null;
  changeAmount?: number | null;
  tips?: number | null;
  note?: string | null;
  /** Required when correcting a completed order through the override endpoint. */
  overrideReason?: string | null;
  /** The total the register showed. The server refuses a finished sale whose total came out different. */
  expectedTotal?: number | null;
  seniorPwdPersons?: SeniorPwdPersonRequestDto[];
  customerAddress?: string | null;
}
