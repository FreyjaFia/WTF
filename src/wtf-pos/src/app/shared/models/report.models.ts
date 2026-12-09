export type ReportGroupBy = 'Day' | 'Week' | 'Month';

/** Limits a report to orders the shop took (0) or orders customers placed through their link (1). */
export type ReportSource = 0 | 1;

export type ReportType =
  | 'daily-close'
  | 'daily-sales'
  | 'category-sales'
  | 'payments'
  | 'hourly'
  | 'product-sales'
  | 'product-margin'
  | 'menu-engineering'
  | 'promotions'
  | 'staff'
  | 'customers'
  | 'voids'
  | 'senior-pwd'
  | 'customer-links'
  | 'kitchen-speed'
  | 'stock-status'
  | 'waste'
  | 'stock-variance'
  | 'gross-profit'
  | 'profit-loss';

export type WasteReportGroupBy = 'item' | 'reason' | 'staff' | 'day';

export type KitchenSpeedGroupBy = 'day' | 'hour' | 'slowest';

export type ReportSortDirection = 'asc' | 'desc';

/** Every filter a report can take; each report uses the ones it lists in its definition. */
export interface ReportQuery {
  fromDate?: string;
  toDate?: string;
  source?: ReportSource;
  groupBy?: ReportGroupBy;
  categoryId?: number;
  subCategoryId?: number;
  staffId?: string;
  splitAddOns?: boolean;
  wasteGroupBy?: WasteReportGroupBy;
  kitchenGroupBy?: KitchenSpeedGroupBy;
  itemId?: string;
  wasteReasonId?: number;
  reasonId?: number;
}

/** What the on-screen table shows, so the downloaded file matches it. */
export interface ReportExportOptions {
  search?: string;
  sortBy?: string;
  sortDir?: ReportSortDirection;
}

export interface DailySalesReportRowDto {
  periodStart: string;
  totalRevenue: number;
  orderCount: number;
  averageOrderValue: number;
  tipsTotal: number;
  voidCancelledCount: number;
  refundedCount: number;
  refundedAmount: number;
  grossSales: number;
  netSales: number;
  discounts: number;
  seniorPwdDiscounts: number;
}

export interface ProductSalesReportRowDto {
  productId: string;
  productName: string;
  categoryName: string;
  subCategoryName?: string | null;
  quantitySold: number;
  revenue: number;
  revenuePercent: number;
  isAddOn: boolean;
  grossSales: number;
  discounts: number;
  refundedAmount: number;
}

export type ProductCostStatus = 'Known' | 'Partly known' | 'No cost';

export interface ProductMarginReportRowDto {
  productId: string;
  productName: string;
  categoryName: string;
  subCategoryName?: string | null;
  quantitySold: number;
  revenue: number;
  cost: number | null;
  grossProfit: number | null;
  marginPercent: number | null;
  costStatus: ProductCostStatus;
  isAddOn: boolean;
}

export type MenuClass = 'Star' | 'Plowhorse' | 'Puzzle' | 'Dog' | 'Not rated';

export interface MenuEngineeringReportRowDto {
  productId: string;
  productName: string;
  categoryName: string;
  quantitySold: number;
  revenue: number;
  grossProfit: number | null;
  unitProfit: number | null;
  popularityPercent: number | null;
  menuClass: MenuClass;
  costStatus: ProductCostStatus;
}

export interface CategorySalesReportRowDto {
  categoryName: string;
  quantitySold: number;
  grossSales: number;
  discounts: number;
  refundedAmount: number;
  revenue: number;
  revenuePercent: number;
}

export interface PaymentsReportRowDto {
  paymentMethod: string;
  orderCount: number;
  totalAmount: number;
  totalPercent: number;
  grossSales: number;
  discounts: number;
  seniorPwdDiscounts: number;
  refundedAmount: number;
  tips: number;
}

export interface HourlySalesReportRowDto {
  hour: number;
  orderCount: number;
  revenue: number;
  grossSales: number;
  discounts: number;
  seniorPwdDiscounts: number;
  refundedAmount: number;
}

export interface StaffPerformanceReportRowDto {
  staffId: string;
  staffName: string;
  orderCount: number;
  totalRevenue: number;
  averageOrderValue: number;
  tipsReceived: number;
  grossSales: number;
  discounts: number;
  seniorPwdDiscounts: number;
  refundedAmount: number;
}

export interface DailyCloseReportRowDto {
  section: string;
  label: string;
  detail?: string | null;
  orderCount: number;
  amount: number;
  quantity?: number | null;
  unitName?: string | null;
  disputedCount?: number;
  disputedQuantity?: number | null;
}

export interface SeniorPwdReportRowDto {
  id: string;
  orderId: string;
  orderNumber: number;
  orderedAt: string;
  type: string;
  customerName: string;
  idNumber: string;
  coveredAmount: number;
  vatExemptAmount: number;
  discountAmount: number;
  netAmount: number;
  status?: string;
}

export interface VoidedOrderReportRowDto {
  orderId: string;
  orderNumber: number;
  orderedAt: string;
  voidedAt?: string | null;
  kind: string;
  staffName: string;
  voidedBy?: string | null;
  amount: number;
  reason?: string | null;
  reasonId?: number | null;
  approvedByName?: string | null;
  staffVoidRate: number;
}

export interface PromotionPerformanceReportRowDto {
  promotionName: string;
  promotionType: string;
  uses: number;
  revenue: number;
  discountGiven?: number | null;
}

export interface CustomerLinkReportRowDto {
  linkId?: string | null;
  customerName: string;
  orderCount: number;
  acceptedCount: number;
  rejectedCount: number;
  awaitingCount: number;
  pickupCount: number;
  deliveryCount: number;
  revenue: number;
  averageMinutesToAccept?: number | null;
  averageMinutesToReady?: number | null;
  rejectionReasons?: string | null;
}

export interface CustomerReportRowDto {
  customerId: string;
  customerName: string;
  orderCount: number;
  totalSpent: number;
  averageOrderValue: number;
  lastVisit: string;
  isNew: boolean;
  loyaltyPoints: number;
}

export interface StockStatusReportRowDto {
  itemId: string;
  itemName: string;
  unitName: string;
  currentQuantity: number;
  warningQuantity?: number | null;
  criticalQuantity?: number | null;
  status: string;
  costPrice?: number | null;
  stockValue: number;
  branchName?: string | null;
}

export interface GrossProfitReportRowDto {
  periodStart: string;
  netSales: number;
  cost: number;
  theoreticalProfit: number | null;
  wasteCost: number;
  countVariance: number;
  actualProfit: number | null;
  marginPercent: number | null;
  costStatus: ProductCostStatus;
}

export interface ProfitLossReportRowDto {
  periodStart: string;
  netSales: number;
  cost: number;
  wasteCost: number;
  countVariance: number;
  actualProfit: number | null;
  expenses: number;
  operatingProfit: number | null;
  marginPercent: number | null;
  costStatus: ProductCostStatus;
}

export interface StockVarianceReportRowDto {
  itemId: string;
  itemName: string;
  unitName: string;
  opening: number;
  received: number;
  theoreticalUsage: number;
  waste: number;
  corrections: number;
  actualUsage: number;
  closing: number;
  variance: number;
  variancePercent?: number | null;
  varianceValue?: number | null;
  status: string;
}

export interface WasteReportRowDto {
  groupKey: string;
  label: string;
  unitName?: string | null;
  entryCount: number;
  quantity: number;
  disputedCount: number;
  disputedQuantity: number;
}

export interface KitchenSpeedReportRowDto {
  groupKey: string;
  label: string;
  orderCount: number;
  averageWaitMinutes: number | null;
  waitCount: number;
  averageMakingMinutes: number | null;
  makingCount: number;
  averagePickupMinutes: number | null;
  pickupCount: number;
  averageTotalMinutes: number | null;
  totalCount: number;
  overTargetCount: number;
  overTargetPercent: number;
  orderedAt?: string | null;
}

export interface MonthlyReportWorkbookStatusDto {
  year: number;
  month: number;
  exists: boolean;
  fileName: string;
  generatedAtUtc?: string | null;
  sizeBytes?: number | null;
}
