import {
  average,
  combineAverages,
  overTargetPercent,
  marginPercentOf,
  ProfitRow,
  sumAmounts,
  summarizeProfit,
} from '@shared/calculations';
import {
  CategorySalesReportRowDto,
  CustomerLinkReportRowDto,
  CustomerReportRowDto,
  DailyCloseReportRowDto,
  DailySalesReportRowDto,
  GrossProfitReportRowDto,
  HourlySalesReportRowDto,
  KitchenSpeedReportRowDto,
  PaymentsReportRowDto,
  ProductMarginReportRowDto,
  ProductSalesReportRowDto,
  ProfitLossReportRowDto,
  PromotionPerformanceReportRowDto,
  ReportGroupBy,
  ReportSortDirection,
  ReportType,
  StaffPerformanceReportRowDto,
  StockStatusReportRowDto,
  StockVarianceReportRowDto,
  VoidedOrderReportRowDto,
  SeniorPwdReportRowDto,
  WasteReportRowDto,
} from '@shared/models';

export type ReportRow = Record<string, unknown>;

export type ColumnFormat =
  | 'text'
  | 'money'
  | 'integer'
  | 'decimal'
  | 'percent'
  | 'dateTime'
  | 'minutes';

export type ReportGroup = 'Sales' | 'Products' | 'Staff' | 'Customers' | 'Operations' | 'Inventory';

export type ReportFilterKind =
  | 'groupBy'
  | 'wasteGroupBy'
  | 'kitchenGroupBy'
  | 'productCategory'
  | 'staff'
  | 'voidReason'
  | 'splitAddOns';

export interface ReportContext {
  groupBy: ReportGroupBy;
}

export interface ReportColumn {
  key: string;
  header: string;
  format: ColumnFormat;
  align?: 'start' | 'end';
  label?: (row: ReportRow, context: ReportContext) => string;
  total?: (rows: readonly ReportRow[]) => number | null;
  badge?: (row: ReportRow) => 'success' | 'amber' | 'default';
  cellClass?: (row: ReportRow) => string;
  lowPriority?: boolean;
}

export interface ReportTotal {
  label: string;
  value: number;
  format: 'money' | 'integer' | 'percent' | 'minutes';
  unavailable?: boolean;
}

export interface ChartPoint {
  label: string;
  value: number;
}

export interface ReportChart {
  kind: 'bar' | 'area' | 'donut';
  title: string;
  points: (rows: readonly ReportRow[], context: ReportContext) => ChartPoint[];
}

export interface ReportDefinition {
  type: ReportType;
  title: string;
  description: string;
  note?: string;
  group: ReportGroup;
  icon: string;
  columns: readonly ReportColumn[];
  defaultSort: { key: string; direction: ReportSortDirection } | null;
  filters: readonly ReportFilterKind[];
  usesDateRange: boolean;
  usesSource: boolean;
  totals: (rows: readonly ReportRow[]) => ReportTotal[];
  chart?: ReportChart;
}

export interface ReportGroupSection {
  group: ReportGroup;
  description: string;
}

export const REPORT_GROUPS: readonly ReportGroupSection[] = [
  { group: 'Sales', description: 'Revenue, payments and the daily close' },
  { group: 'Products', description: 'What sells and which promotions work' },
  { group: 'Staff', description: 'Who took the orders' },
  { group: 'Customers', description: 'Who buys and how often' },
  { group: 'Operations', description: 'Voids, refunds and online orders' },
  { group: 'Inventory', description: 'Stock on hand' },
];

const STEP_GROSS: ReportColumn = {
  key: 'grossSales',
  header: 'Gross',
  format: 'money',
  align: 'end',
};
const STEP_DISCOUNT: ReportColumn = {
  key: 'discounts',
  header: 'Discount',
  format: 'money',
  align: 'end',
};
const STEP_SENIOR_PWD: ReportColumn = {
  key: 'seniorPwdDiscounts',
  header: 'Senior/PWD',
  format: 'money',
  align: 'end',
};
const STEP_REFUNDED: ReportColumn = {
  key: 'refundedAmount',
  header: 'Refunded',
  format: 'money',
  align: 'end',
};

const TOP_CHART_ROWS = 6;
const CHART_LABEL_LENGTH = 14;

function rowsOf<T>(rows: readonly ReportRow[]): T[] {
  return rows as unknown as T[];
}

function sum<T>(rows: readonly T[], pick: (row: T) => number): number {
  return sumAmounts(rows.map(pick));
}

function count<T>(rows: readonly T[], pick: (row: T) => number): number {
  return rows.reduce((total, row) => total + pick(row), 0);
}

function shortLabel(text: string): string {
  return text.length > CHART_LABEL_LENGTH ? `${text.slice(0, CHART_LABEL_LENGTH - 1)}.` : text;
}

function hourLabel(hour: number): string {
  if (hour === 0) {
    return '12a';
  }

  if (hour < 12) {
    return `${hour}a`;
  }

  return hour === 12 ? '12p' : `${hour - 12}p`;
}

// The API sends shop-local times without a zone and the UTC interceptor appends "Z"; drop it so they show as sent.
export function parseShopLocal(value: string): Date {
  return new Date(value.replace(/Z$/, ''));
}

export function hourRangeLabel(hour: number): string {
  const next = (hour + 1) % 24;
  return `${String(hour).padStart(2, '0')}:00 - ${String(next).padStart(2, '0')}:00`;
}

export function periodLabel(periodStart: string, groupBy: ReportGroupBy): string {
  const start = parseShopLocal(periodStart);
  if (Number.isNaN(start.getTime())) {
    return periodStart;
  }

  if (groupBy === 'Week') {
    const end = new Date(start);
    end.setDate(start.getDate() + 6);
    const startLabel = start.toLocaleDateString(undefined, { month: 'long', day: 'numeric' });
    const endLabel = end.toLocaleDateString(undefined, {
      month: 'long',
      day: 'numeric',
      year: 'numeric',
    });
    return `${startLabel} - ${endLabel}`;
  }

  if (groupBy === 'Month') {
    return start.toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
  }

  const dateLabel = start.toLocaleDateString(undefined, {
    month: 'long',
    day: 'numeric',
    year: 'numeric',
  });
  return `${dateLabel} (${start.toLocaleDateString(undefined, { weekday: 'short' })})`;
}

export function periodHeader(groupBy: ReportGroupBy): string {
  if (groupBy === 'Week') {
    return 'Week';
  }

  return groupBy === 'Month' ? 'Month' : 'Date';
}

const dailySales: ReportDefinition = {
  type: 'daily-sales',
  title: 'Daily Sales Summary',
  description: 'Gross sales, refunds and net sales by day, week or month',
  group: 'Sales',
  icon: 'icon-trending-up',
  columns: [
    {
      key: 'periodStart',
      header: 'Date',
      format: 'text',
      label: (row, context) => periodLabel(String(row['periodStart']), context.groupBy),
    },
    { key: 'grossSales', header: 'Gross Sales', format: 'money', align: 'end' },
    { key: 'discounts', header: 'Discounts', format: 'money', align: 'end' },
    { key: 'seniorPwdDiscounts', header: 'Senior/PWD', format: 'money', align: 'end' },
    { key: 'refundedAmount', header: 'Refunded', format: 'money', align: 'end' },
    { key: 'netSales', header: 'Net Sales', format: 'money', align: 'end' },
    { key: 'orderCount', header: 'Orders', format: 'integer', align: 'end' },
    { key: 'averageOrderValue', header: 'Avg/Order', format: 'money', align: 'end' },
    { key: 'tipsTotal', header: 'Tips', format: 'money', align: 'end' },
    { key: 'voidCancelledCount', header: 'Void/Cancelled', format: 'integer', align: 'end' },
  ],
  defaultSort: { key: 'periodStart', direction: 'desc' },
  filters: ['groupBy'],
  usesDateRange: true,
  usesSource: true,
  totals: (all) => {
    const rows = rowsOf<DailySalesReportRowDto>(all);
    const netSales = sum(rows, (row) => row.netSales);
    const orders = count(rows, (row) => row.orderCount);
    return [
      { label: 'Gross Sales', value: sum(rows, (row) => row.grossSales), format: 'money' },
      { label: 'Refunded', value: sum(rows, (row) => row.refundedAmount), format: 'money' },
      { label: 'Net Sales', value: netSales, format: 'money' },
      { label: 'Orders', value: orders, format: 'integer' },
      { label: 'Avg/Order', value: average(netSales, orders), format: 'money' },
      { label: 'Tips', value: sum(rows, (row) => row.tipsTotal), format: 'money' },
    ];
  },
  chart: {
    kind: 'area',
    title: 'Net sales',
    points: (all, context) =>
      rowsOf<DailySalesReportRowDto>(all)
        .slice()
        .sort((a, b) => a.periodStart.localeCompare(b.periodStart))
        .map((row) => ({
          label: shortLabel(
            parseShopLocal(row.periodStart).toLocaleDateString(undefined, {
              month: context.groupBy === 'Month' ? 'short' : 'numeric',
              day: context.groupBy === 'Month' ? undefined : 'numeric',
            }),
          ),
          value: row.netSales,
        })),
  },
};

const grossProfit: ReportDefinition = {
  type: 'gross-profit',
  title: 'Gross Profit',
  description: 'Net sales less cost, waste and count corrections, by day, week or month',
  note: 'Profit (recipes) is what the sales and recipes say. Actual profit also takes off waste and the corrections found on counts. Waste and corrections are placed in the day they were recorded, and all sources are included. Days where some sales have no cost are marked Partly known.',
  group: 'Sales',
  icon: 'icon-coins',
  columns: [
    {
      key: 'periodStart',
      header: 'Date',
      format: 'text',
      label: (row, context) => periodLabel(String(row['periodStart']), context.groupBy),
    },
    { key: 'netSales', header: 'Net Sales', format: 'money', align: 'end' },
    { key: 'cost', header: 'Cost', format: 'money', align: 'end' },
    { key: 'theoreticalProfit', header: 'Profit (recipes)', format: 'money', align: 'end' },
    { key: 'wasteCost', header: 'Waste', format: 'money', align: 'end' },
    { key: 'countVariance', header: 'Count Variance', format: 'money', align: 'end' },
    {
      key: 'actualProfit',
      header: 'Actual Profit',
      format: 'money',
      align: 'end',
      cellClass: (row) => (Number(row['actualProfit']) < 0 ? 'text-red-600' : ''),
    },
    {
      key: 'marginPercent',
      header: 'Margin %',
      format: 'percent',
      align: 'end',
      total: (rows) => marginPercentOf(profitRowsOf(rows)),
    },
    {
      key: 'costStatus',
      header: 'Cost (status)',
      format: 'text',
      badge: (row) => COST_STATUS_BADGE[String(row['costStatus'])] ?? 'default',
    },
  ],
  defaultSort: { key: 'periodStart', direction: 'desc' },
  filters: ['groupBy'],
  usesDateRange: true,
  usesSource: false,
  totals: (all) => {
    const rows = rowsOf<GrossProfitReportRowDto>(all);
    const summary = summarizeProfit(profitRowsOf(all));
    return [
      { label: 'Net Sales', value: summary.revenue, format: 'money' },
      { label: 'Cost', value: summary.cost, format: 'money' },
      {
        label: 'Profit (recipes)',
        value: sum(rows, (row) => row.theoreticalProfit ?? 0),
        format: 'money',
      },
      { label: 'Waste', value: sum(rows, (row) => row.wasteCost), format: 'money' },
      { label: 'Count Variance', value: sum(rows, (row) => row.countVariance), format: 'money' },
      { label: 'Actual Profit', value: summary.grossProfit, format: 'money' },
      {
        label: 'Margin',
        value: summary.marginPercent ?? 0,
        format: 'percent',
        unavailable: summary.marginPercent === null,
      },
      { label: 'Days without a full cost', value: summary.rowsWithoutFullCost, format: 'integer' },
    ];
  },
  chart: {
    kind: 'area',
    title: 'Actual profit',
    points: (all, context) =>
      rowsOf<GrossProfitReportRowDto>(all)
        .slice()
        .sort((a, b) => a.periodStart.localeCompare(b.periodStart))
        .map((row) => ({
          label: shortLabel(
            parseShopLocal(row.periodStart).toLocaleDateString(undefined, {
              month: context.groupBy === 'Month' ? 'short' : 'numeric',
              day: context.groupBy === 'Month' ? undefined : 'numeric',
            }),
          ),
          value: row.actualProfit ?? 0,
        })),
  },
};

const profitLoss: ReportDefinition = {
  type: 'profit-loss',
  title: 'Profit and Loss',
  description: 'Gross profit less expenses, by day, week or month: an estimate of operating profit',
  note: 'An estimate, not accounting. Gross profit is the Gross Profit report (net sales less cost, waste and count corrections). Expenses are the ones entered under Expenses, placed in the day they are dated. A period where the cost of some sales is unknown is marked Partly known; one with no known cost shows no operating profit.',
  group: 'Sales',
  icon: 'icon-coins',
  columns: [
    {
      key: 'periodStart',
      header: 'Date',
      format: 'text',
      label: (row, context) => periodLabel(String(row['periodStart']), context.groupBy),
    },
    { key: 'netSales', header: 'Net Sales', format: 'money', align: 'end' },
    { key: 'cost', header: 'Cost', format: 'money', align: 'end' },
    { key: 'wasteCost', header: 'Waste', format: 'money', align: 'end' },
    { key: 'countVariance', header: 'Count Variance', format: 'money', align: 'end' },
    {
      key: 'actualProfit',
      header: 'Gross Profit',
      format: 'money',
      align: 'end',
      cellClass: (row) => (Number(row['actualProfit']) < 0 ? 'text-red-600' : ''),
    },
    { key: 'expenses', header: 'Expenses', format: 'money', align: 'end' },
    {
      key: 'operatingProfit',
      header: 'Operating Profit',
      format: 'money',
      align: 'end',
      cellClass: (row) => (Number(row['operatingProfit']) < 0 ? 'text-red-600' : ''),
    },
    {
      key: 'marginPercent',
      header: 'Margin %',
      format: 'percent',
      align: 'end',
      total: (rows) => marginPercentOf(operatingRowsOf(rows)),
    },
    {
      key: 'costStatus',
      header: 'Cost (status)',
      format: 'text',
      badge: (row) => COST_STATUS_BADGE[String(row['costStatus'])] ?? 'default',
    },
  ],
  defaultSort: { key: 'periodStart', direction: 'desc' },
  filters: ['groupBy'],
  usesDateRange: true,
  usesSource: false,
  totals: (all) => {
    const rows = rowsOf<ProfitLossReportRowDto>(all);
    const operating = sum(rows, (row) => row.operatingProfit ?? 0);
    const margin = marginPercentOf(operatingRowsOf(all));
    return [
      { label: 'Net Sales', value: sum(rows, (row) => row.netSales), format: 'money' },
      { label: 'Gross Profit', value: sum(rows, (row) => row.actualProfit ?? 0), format: 'money' },
      { label: 'Expenses', value: sum(rows, (row) => row.expenses), format: 'money' },
      { label: 'Operating Profit', value: operating, format: 'money' },
      {
        label: 'Margin',
        value: margin ?? 0,
        format: 'percent',
        unavailable: margin === null,
      },
      {
        label: 'Periods without a full cost',
        value: rows.filter((row) => row.costStatus !== 'Known').length,
        format: 'integer',
      },
    ];
  },
  chart: {
    kind: 'area',
    title: 'Operating profit',
    points: (all, context) =>
      rowsOf<ProfitLossReportRowDto>(all)
        .slice()
        .sort((a, b) => a.periodStart.localeCompare(b.periodStart))
        .map((row) => ({
          label: shortLabel(
            parseShopLocal(row.periodStart).toLocaleDateString(undefined, {
              month: context.groupBy === 'Month' ? 'short' : 'numeric',
              day: context.groupBy === 'Month' ? undefined : 'numeric',
            }),
          ),
          value: row.operatingProfit ?? 0,
        })),
  },
};

const dailyClose: ReportDefinition = {
  type: 'daily-close',
  title: 'Daily Close',
  description: 'Z-report: sales, cash vs GCash, tips, voids and staff totals for the day',
  group: 'Sales',
  icon: 'icon-receipt',
  columns: [
    { key: 'section', header: 'Section', format: 'text' },
    { key: 'label', header: 'Item', format: 'text' },
    { key: 'detail', header: 'Details', format: 'text' },
    { key: 'orderCount', header: 'Orders / Entries', format: 'integer', align: 'end' },
    {
      key: 'amount',
      header: 'Amount',
      format: 'money',
      align: 'end',
      label: (row) => {
        const unit = String(row['unitName'] ?? '');
        if (row['section'] === 'Waste' && row['quantity'] != null && unit) {
          return `${formatDecimal(Number(row['quantity']))} ${unit}`;
        }

        return formatDecimal(Number(row['amount'] ?? 0));
      },
    },
  ],
  defaultSort: null,
  filters: [],
  usesDateRange: true,
  usesSource: true,
  totals: (all) => {
    const sales = rowsOf<DailyCloseReportRowDto>(all).filter((row) => row.section === 'Sales');
    const amountOf = (label: string): number =>
      sales.find((row) => row.label === label)?.amount ?? 0;
    return [
      { label: 'Gross Sales', value: amountOf('Gross sales'), format: 'money' },
      { label: 'Refunds', value: amountOf('Refunds'), format: 'money' },
      { label: 'Net Sales', value: amountOf('Net sales'), format: 'money' },
      { label: 'Tips', value: amountOf('Tips'), format: 'money' },
    ];
  },
};

const payments: ReportDefinition = {
  type: 'payments',
  title: 'Payment Method Breakdown',
  description: 'Orders and amounts by payment method',
  group: 'Sales',
  icon: 'icon-coins',
  columns: [
    { key: 'paymentMethod', header: 'Payment Method', format: 'text' },
    { key: 'orderCount', header: 'Orders', format: 'integer', align: 'end' },
    STEP_GROSS,
    STEP_DISCOUNT,
    STEP_SENIOR_PWD,
    STEP_REFUNDED,
    { key: 'totalAmount', header: 'Net', format: 'money', align: 'end' },
    { key: 'tips', header: 'Tips', format: 'money', align: 'end' },
    { key: 'totalPercent', header: 'Net %', format: 'percent', align: 'end' },
  ],
  defaultSort: { key: 'totalAmount', direction: 'desc' },
  filters: [],
  usesDateRange: true,
  usesSource: true,
  totals: (all) => {
    const rows = rowsOf<PaymentsReportRowDto>(all);
    return [
      { label: 'Total Amount', value: sum(rows, (row) => row.totalAmount), format: 'money' },
      { label: 'Tips', value: sum(rows, (row) => row.tips), format: 'money' },
      { label: 'Orders', value: count(rows, (row) => row.orderCount), format: 'integer' },
    ];
  },
  chart: {
    kind: 'donut',
    title: 'Share of sales',
    points: (all) =>
      rowsOf<PaymentsReportRowDto>(all).map((row) => ({
        label: row.paymentMethod,
        value: row.totalAmount,
      })),
  },
};

const hourly: ReportDefinition = {
  type: 'hourly',
  title: 'Hourly Sales Distribution',
  description: 'Orders and revenue by hour of the day',
  group: 'Sales',
  icon: 'icon-history',
  columns: [
    {
      key: 'hour',
      header: 'Hour Range',
      format: 'text',
      label: (row) => hourRangeLabel(Number(row['hour'])),
    },
    { key: 'orderCount', header: 'Orders', format: 'integer', align: 'end' },
    STEP_GROSS,
    STEP_DISCOUNT,
    STEP_SENIOR_PWD,
    STEP_REFUNDED,
    { key: 'revenue', header: 'Net', format: 'money', align: 'end' },
  ],
  defaultSort: { key: 'hour', direction: 'asc' },
  filters: [],
  usesDateRange: true,
  usesSource: true,
  totals: (all) => {
    const rows = rowsOf<HourlySalesReportRowDto>(all);
    const peak = rows.reduce<HourlySalesReportRowDto | null>(
      (best, row) => (best === null || row.revenue > best.revenue ? row : best),
      null,
    );
    return [
      { label: 'Total Revenue', value: sum(rows, (row) => row.revenue), format: 'money' },
      { label: 'Orders', value: count(rows, (row) => row.orderCount), format: 'integer' },
      { label: 'Peak Hour Revenue', value: peak?.revenue ?? 0, format: 'money' },
    ];
  },
  chart: {
    kind: 'bar',
    title: 'Revenue by hour',
    points: (all) =>
      rowsOf<HourlySalesReportRowDto>(all)
        .slice()
        .sort((a, b) => a.hour - b.hour)
        .map((row) => ({ label: hourLabel(row.hour), value: row.revenue })),
  },
};

const productSales: ReportDefinition = {
  type: 'product-sales',
  title: 'Product Sales Breakdown',
  description: 'Quantity and revenue per product, bundle and add-on',
  group: 'Products',
  icon: 'icon-coffee',
  columns: [
    { key: 'productName', header: 'Product', format: 'text' },
    { key: 'categoryName', header: 'Category', format: 'text' },
    {
      key: 'subCategoryName',
      header: 'Subcategory/Type',
      format: 'text',
      label: (row) => String(row['subCategoryName'] ?? '-'),
    },
    { key: 'quantitySold', header: 'Qty', format: 'integer', align: 'end' },
    STEP_GROSS,
    STEP_DISCOUNT,
    STEP_REFUNDED,
    { key: 'revenue', header: 'Net', format: 'money', align: 'end' },
    { key: 'revenuePercent', header: 'Net %', format: 'percent', align: 'end' },
  ],
  defaultSort: { key: 'revenue', direction: 'desc' },
  filters: ['productCategory', 'splitAddOns'],
  usesDateRange: true,
  usesSource: true,
  totals: (all) => {
    const rows = rowsOf<ProductSalesReportRowDto>(all);
    return [
      { label: 'Total Revenue', value: sum(rows, (row) => row.revenue), format: 'money' },
      { label: 'Total Quantity', value: count(rows, (row) => row.quantitySold), format: 'integer' },
    ];
  },
  chart: {
    kind: 'bar',
    title: 'Top products by revenue',
    points: (all) =>
      rowsOf<ProductSalesReportRowDto>(all)
        .slice()
        .sort((a, b) => b.revenue - a.revenue)
        .slice(0, TOP_CHART_ROWS)
        .map((row) => ({ label: shortLabel(row.productName), value: row.revenue })),
  },
};

const COST_STATUS_BADGE: Record<string, 'success' | 'amber' | 'default'> = {
  Known: 'success',
  'Partly known': 'amber',
};

const productMargin: ReportDefinition = {
  type: 'product-margin',
  title: 'Product Profit',
  description: 'Net sales, cost and profit per product, with how far the cost can be trusted',
  note: 'Cost comes from the stock each sale used, at the cost it had then. Products with no stock recipe show No cost instead of looking free.',
  group: 'Products',
  icon: 'icon-coins',
  columns: [
    { key: 'productName', header: 'Product', format: 'text' },
    { key: 'categoryName', header: 'Category', format: 'text' },
    { key: 'quantitySold', header: 'Qty', format: 'integer', align: 'end' },
    { key: 'revenue', header: 'Net', format: 'money', align: 'end' },
    { key: 'cost', header: 'Cost', format: 'money', align: 'end' },
    {
      key: 'grossProfit',
      header: 'Profit',
      format: 'money',
      align: 'end',
      cellClass: (row) => (Number(row['grossProfit']) < 0 ? 'text-red-600' : ''),
    },
    {
      key: 'marginPercent',
      header: 'Margin %',
      format: 'percent',
      align: 'end',
      total: (rows) => marginPercentOf(rowsOf<ProductMarginReportRowDto>(rows)),
    },
    {
      key: 'costStatus',
      header: 'Cost (status)',
      format: 'text',
      badge: (row) => COST_STATUS_BADGE[String(row['costStatus'])] ?? 'default',
    },
  ],
  defaultSort: { key: 'grossProfit', direction: 'desc' },
  filters: ['productCategory'],
  usesDateRange: true,
  usesSource: true,
  totals: (all) => {
    const summary = summarizeProfit(rowsOf<ProductMarginReportRowDto>(all));
    return [
      { label: 'Net Revenue', value: summary.revenue, format: 'money' },
      { label: 'Cost', value: summary.cost, format: 'money' },
      { label: 'Gross Profit', value: summary.grossProfit, format: 'money' },
      {
        label: 'Margin',
        value: summary.marginPercent ?? 0,
        format: 'percent',
        unavailable: summary.marginPercent === null,
      },
      { label: 'Rows without a full cost', value: summary.rowsWithoutFullCost, format: 'integer' },
    ];
  },
};

const MENU_CLASS_BADGE: Record<string, 'success' | 'amber' | 'default'> = {
  Star: 'success',
  Plowhorse: 'amber',
};

const menuEngineering: ReportDefinition = {
  type: 'menu-engineering',
  title: 'Menu Engineering',
  description: 'Sorts the menu into Stars, Plowhorses, Puzzles and Dogs by popularity and profit per sale',
  note: 'Popular means at least 70% of an even share of the units sold. High margin means profit per unit at or above the average. Only products with a full cost are rated. Star: keep and promote. Plowhorse: popular but earns little, consider a higher price or a cheaper recipe. Puzzle: earns well but sells little, promote it. Dog: sells little and earns little, consider dropping it.',
  group: 'Products',
  icon: 'icon-coins',
  columns: [
    { key: 'productName', header: 'Product', format: 'text' },
    { key: 'categoryName', header: 'Category', format: 'text' },
    { key: 'quantitySold', header: 'Qty', format: 'integer', align: 'end' },
    { key: 'popularityPercent', header: 'Share %', format: 'percent', align: 'end' },
    { key: 'unitProfit', header: 'Profit / Unit', format: 'money', align: 'end' },
    { key: 'grossProfit', header: 'Profit', format: 'money', align: 'end' },
    {
      key: 'menuClass',
      header: 'Class',
      format: 'text',
      badge: (row) => MENU_CLASS_BADGE[String(row['menuClass'])] ?? 'default',
    },
    {
      key: 'costStatus',
      header: 'Cost (status)',
      format: 'text',
      badge: (row) => COST_STATUS_BADGE[String(row['costStatus'])] ?? 'default',
    },
  ],
  defaultSort: { key: 'grossProfit', direction: 'desc' },
  filters: ['productCategory'],
  usesDateRange: true,
  usesSource: true,
  totals: (all) => {
    const count = (menuClass: string): number => all.filter((row) => String(row['menuClass']) === menuClass).length;
    return [
      { label: 'Stars', value: count('Star'), format: 'integer' },
      { label: 'Plowhorses', value: count('Plowhorse'), format: 'integer' },
      { label: 'Puzzles', value: count('Puzzle'), format: 'integer' },
      { label: 'Dogs', value: count('Dog'), format: 'integer' },
      { label: 'Not rated (no full cost)', value: count('Not rated'), format: 'integer' },
    ];
  },
};

const categorySales: ReportDefinition = {
  type: 'category-sales',
  title: 'Sales by Category',
  description: 'Gross, discounts, refunds and net per category, promotions and add-ons',
  group: 'Products',
  icon: 'icon-category',
  columns: [
    { key: 'categoryName', header: 'Category', format: 'text' },
    { key: 'quantitySold', header: 'Qty', format: 'integer', align: 'end' },
    STEP_GROSS,
    STEP_DISCOUNT,
    STEP_REFUNDED,
    { key: 'revenue', header: 'Net', format: 'money', align: 'end' },
    { key: 'revenuePercent', header: 'Net %', format: 'percent', align: 'end' },
  ],
  defaultSort: { key: 'revenue', direction: 'desc' },
  filters: [],
  usesDateRange: true,
  usesSource: true,
  totals: (all) => {
    const rows = rowsOf<CategorySalesReportRowDto>(all);
    return [
      { label: 'Gross', value: sum(rows, (row) => row.grossSales), format: 'money' },
      { label: 'Discounts', value: sum(rows, (row) => row.discounts), format: 'money' },
      { label: 'Refunded', value: sum(rows, (row) => row.refundedAmount), format: 'money' },
      { label: 'Net', value: sum(rows, (row) => row.revenue), format: 'money' },
    ];
  },
  chart: {
    kind: 'bar',
    title: 'Net by category',
    points: (all) =>
      rowsOf<CategorySalesReportRowDto>(all)
        .slice()
        .sort((a, b) => b.revenue - a.revenue)
        .slice(0, TOP_CHART_ROWS)
        .map((row) => ({ label: shortLabel(row.categoryName), value: row.revenue })),
  },
};

const promotions: ReportDefinition = {
  type: 'promotions',
  title: 'Promotions Performance',
  description: 'Uses, revenue and discount given per promotion',
  group: 'Products',
  icon: 'icon-promotion',
  columns: [
    { key: 'promotionName', header: 'Promotion', format: 'text' },
    { key: 'promotionType', header: 'Type', format: 'text' },
    { key: 'uses', header: 'Uses', format: 'integer', align: 'end' },
    { key: 'revenue', header: 'Revenue', format: 'money', align: 'end' },
    {
      key: 'discountGiven',
      header: 'Discount Given',
      format: 'money',
      align: 'end',
    },
  ],
  defaultSort: { key: 'revenue', direction: 'desc' },
  filters: [],
  usesDateRange: true,
  usesSource: true,
  totals: (all) => {
    const rows = rowsOf<PromotionPerformanceReportRowDto>(all);
    return [
      { label: 'Total Uses', value: count(rows, (row) => row.uses), format: 'integer' },
      { label: 'Total Revenue', value: sum(rows, (row) => row.revenue), format: 'money' },
      {
        label: 'Discount Given',
        value: sum(rows, (row) => row.discountGiven ?? 0),
        format: 'money',
      },
    ];
  },
  chart: {
    kind: 'bar',
    title: 'Revenue by promotion',
    points: (all) =>
      rowsOf<PromotionPerformanceReportRowDto>(all)
        .slice()
        .sort((a, b) => b.revenue - a.revenue)
        .slice(0, TOP_CHART_ROWS)
        .map((row) => ({ label: shortLabel(row.promotionName), value: row.revenue })),
  },
};

const staff: ReportDefinition = {
  type: 'staff',
  title: 'Staff Performance',
  description: 'Orders, revenue and tips per staff member',
  group: 'Staff',
  icon: 'icon-user',
  columns: [
    { key: 'staffName', header: 'Staff', format: 'text' },
    { key: 'orderCount', header: 'Orders', format: 'integer', align: 'end' },
    STEP_GROSS,
    STEP_DISCOUNT,
    STEP_SENIOR_PWD,
    STEP_REFUNDED,
    { key: 'totalRevenue', header: 'Net', format: 'money', align: 'end' },
    { key: 'averageOrderValue', header: 'Avg/Order', format: 'money', align: 'end' },
    { key: 'tipsReceived', header: 'Tips', format: 'money', align: 'end' },
  ],
  defaultSort: { key: 'totalRevenue', direction: 'desc' },
  filters: ['staff'],
  usesDateRange: true,
  usesSource: true,
  totals: (all) => {
    const rows = rowsOf<StaffPerformanceReportRowDto>(all);
    const revenue = sum(rows, (row) => row.totalRevenue);
    const orders = count(rows, (row) => row.orderCount);
    return [
      { label: 'Total Revenue', value: revenue, format: 'money' },
      { label: 'Orders', value: orders, format: 'integer' },
      { label: 'Avg/Order', value: average(revenue, orders), format: 'money' },
      { label: 'Tips', value: sum(rows, (row) => row.tipsReceived), format: 'money' },
    ];
  },
  chart: {
    kind: 'bar',
    title: 'Revenue by staff',
    points: (all) =>
      rowsOf<StaffPerformanceReportRowDto>(all)
        .slice()
        .sort((a, b) => b.totalRevenue - a.totalRevenue)
        .slice(0, TOP_CHART_ROWS)
        .map((row) => ({ label: shortLabel(row.staffName), value: row.totalRevenue })),
  },
};

const customers: ReportDefinition = {
  type: 'customers',
  title: 'Customers',
  description: 'Top spenders, new vs returning, last visit and loyalty points',
  group: 'Customers',
  icon: 'icon-people',
  columns: [
    { key: 'customerName', header: 'Customer', format: 'text' },
    {
      key: 'isNew',
      header: 'Type',
      format: 'text',
      label: (row) => (row['isNew'] === true ? 'New' : 'Returning'),
    },
    { key: 'orderCount', header: 'Orders', format: 'integer', align: 'end' },
    { key: 'totalSpent', header: 'Spent', format: 'money', align: 'end' },
    { key: 'averageOrderValue', header: 'Avg/Order', format: 'money', align: 'end' },
    { key: 'lastVisit', header: 'Last Visit', format: 'dateTime' },
    { key: 'loyaltyPoints', header: 'Loyalty Points', format: 'integer', align: 'end' },
  ],
  defaultSort: { key: 'totalSpent', direction: 'desc' },
  filters: [],
  usesDateRange: true,
  usesSource: true,
  totals: (all) => {
    const rows = rowsOf<CustomerReportRowDto>(all);
    return [
      { label: 'Customers', value: rows.length, format: 'integer' },
      { label: 'New', value: rows.filter((row) => row.isNew).length, format: 'integer' },
      { label: 'Returning', value: rows.filter((row) => !row.isNew).length, format: 'integer' },
      { label: 'Total Spent', value: sum(rows, (row) => row.totalSpent), format: 'money' },
    ];
  },
  chart: {
    kind: 'bar',
    title: 'Top spenders',
    points: (all) =>
      rowsOf<CustomerReportRowDto>(all)
        .slice()
        .sort((a, b) => b.totalSpent - a.totalSpent)
        .slice(0, TOP_CHART_ROWS)
        .map((row) => ({ label: shortLabel(row.customerName), value: row.totalSpent })),
  },
};

const voids: ReportDefinition = {
  type: 'voids',
  title: 'Voids and Refunds',
  description: 'Every cancelled, rejected and refunded order with its reason',
  group: 'Operations',
  icon: 'icon-delete',
  columns: [
    {
      key: 'orderNumber',
      header: 'Order',
      format: 'text',
      label: (row) => `#${String(row['orderNumber'])}`,
    },
    { key: 'orderedAt', header: 'Ordered', format: 'dateTime' },
    { key: 'voidedAt', header: 'Voided', format: 'dateTime' },
    { key: 'kind', header: 'Type', format: 'text' },
    { key: 'staffName', header: 'Staff', format: 'text' },
    {
      key: 'voidedBy',
      header: 'Voided By',
      format: 'text',
      label: (row) => String(row['voidedBy'] ?? '-'),
    },
    { key: 'amount', header: 'Amount', format: 'money', align: 'end' },
    {
      key: 'reason',
      header: 'Reason',
      format: 'text',
      label: (row) => String(row['reason'] ?? '-'),
    },
    {
      key: 'approvedByName',
      header: 'Approved By',
      format: 'text',
      label: (row) => String(row['approvedByName'] ?? '-'),
    },
    { key: 'staffVoidRate', header: 'Staff Void Rate', format: 'percent', align: 'end' },
  ],
  defaultSort: { key: 'voidedAt', direction: 'desc' },
  filters: ['voidReason'],
  usesDateRange: true,
  usesSource: true,
  totals: (all) => {
    const rows = rowsOf<VoidedOrderReportRowDto>(all);
    const refunded = rows.filter((row) => row.kind === 'Refunded');
    return [
      { label: 'Voided Orders', value: rows.length, format: 'integer' },
      { label: 'Refunded Amount', value: sum(refunded, (row) => row.amount), format: 'money' },
      { label: 'Refunds', value: refunded.length, format: 'integer' },
      { label: 'Cancelled/Rejected', value: rows.length - refunded.length, format: 'integer' },
    ];
  },
};

const seniorPwd: ReportDefinition = {
  type: 'senior-pwd',
  title: 'Senior and PWD Discounts',
  description: 'Each Senior citizen and PWD discount given, for the BIR claim',
  group: 'Sales',
  icon: 'icon-receipt',
  columns: [
    { key: 'orderedAt', header: 'Date', format: 'dateTime' },
    {
      key: 'orderNumber',
      header: 'Order',
      format: 'text',
      label: (row) => `#${String(row['orderNumber'])}`,
    },
    { key: 'type', header: 'Type', format: 'text' },
    { key: 'status', header: 'Status', format: 'text' },
    { key: 'customerName', header: 'Name', format: 'text' },
    { key: 'idNumber', header: 'ID', format: 'text' },
    { key: 'coveredAmount', header: 'Covered', format: 'money', align: 'end' },
    { key: 'vatExemptAmount', header: 'VAT Exempt', format: 'money', align: 'end' },
    { key: 'discountAmount', header: 'Discount', format: 'money', align: 'end' },
    { key: 'netAmount', header: 'Net', format: 'money', align: 'end' },
  ],
  defaultSort: { key: 'orderedAt', direction: 'desc' },
  filters: [],
  usesDateRange: true,
  usesSource: true,
  totals: (all) => {
    const rows = rowsOf<SeniorPwdReportRowDto>(all);
    return [
      { label: 'Persons', value: rows.length, format: 'integer' },
      { label: 'Covered', value: sum(rows, (row) => row.coveredAmount), format: 'money' },
      { label: 'VAT Exempt', value: sum(rows, (row) => row.vatExemptAmount), format: 'money' },
      { label: 'Discount', value: sum(rows, (row) => row.discountAmount), format: 'money' },
      { label: 'Net', value: sum(rows, (row) => row.netAmount), format: 'money' },
    ];
  },
};

const customerLinks: ReportDefinition = {
  type: 'customer-links',
  title: 'Customer Link Orders',
  description: 'Accepted vs rejected, rejection reasons, response times, pickup vs delivery',
  group: 'Operations',
  icon: 'icon-send',
  columns: [
    { key: 'customerName', header: 'Customer', format: 'text' },
    { key: 'orderCount', header: 'Orders', format: 'integer', align: 'end' },
    { key: 'acceptedCount', header: 'Accepted', format: 'integer', align: 'end' },
    { key: 'rejectedCount', header: 'Rejected', format: 'integer', align: 'end' },
    { key: 'awaitingCount', header: 'Awaiting', format: 'integer', align: 'end' },
    { key: 'pickupCount', header: 'Pickup', format: 'integer', align: 'end' },
    { key: 'deliveryCount', header: 'Delivery', format: 'integer', align: 'end' },
    { key: 'revenue', header: 'Revenue', format: 'money', align: 'end' },
    { key: 'averageMinutesToAccept', header: 'To Accept', format: 'minutes', align: 'end' },
    { key: 'averageMinutesToReady', header: 'To Ready', format: 'minutes', align: 'end' },
    {
      key: 'rejectionReasons',
      header: 'Rejection Reasons',
      format: 'text',
      label: (row) => String(row['rejectionReasons'] ?? '-'),
    },
  ],
  defaultSort: { key: 'orderCount', direction: 'desc' },
  filters: [],
  usesDateRange: true,
  usesSource: false,
  totals: (all) => {
    const rows = rowsOf<CustomerLinkReportRowDto>(all);
    return [
      { label: 'Orders', value: count(rows, (row) => row.orderCount), format: 'integer' },
      { label: 'Accepted', value: count(rows, (row) => row.acceptedCount), format: 'integer' },
      { label: 'Rejected', value: count(rows, (row) => row.rejectedCount), format: 'integer' },
      { label: 'Revenue', value: sum(rows, (row) => row.revenue), format: 'money' },
    ];
  },
};

const stockStatus: ReportDefinition = {
  type: 'stock-status',
  title: 'Stock Status',
  description: 'Items at warning, critical or out of stock, and the value of stock on hand',
  group: 'Inventory',
  icon: 'icon-inventory',
  columns: [
    { key: 'itemName', header: 'Item', format: 'text' },
    { key: 'branchName', header: 'Branch', format: 'text', lowPriority: true },
    { key: 'status', header: 'Status', format: 'text' },
    {
      key: 'currentQuantity',
      header: 'On Hand',
      format: 'decimal',
      align: 'end',
      label: (row) => `${formatDecimal(Number(row['currentQuantity']))} ${String(row['unitName'])}`,
    },
    { key: 'warningQuantity', header: 'Warning At', format: 'decimal', align: 'end' },
    { key: 'criticalQuantity', header: 'Critical At', format: 'decimal', align: 'end' },
    { key: 'costPrice', header: 'Unit Cost', format: 'money', align: 'end' },
    { key: 'stockValue', header: 'Stock Value', format: 'money', align: 'end' },
  ],
  defaultSort: null,
  filters: [],
  usesDateRange: false,
  usesSource: false,
  totals: (all) => {
    const rows = rowsOf<StockStatusReportRowDto>(all);
    return [
      { label: 'Items', value: rows.length, format: 'integer' },
      {
        label: 'Out of Stock',
        value: rows.filter((row) => row.status === 'Out of stock').length,
        format: 'integer',
      },
      {
        label: 'Critical/Warning',
        value: rows.filter((row) => row.status === 'Critical' || row.status === 'Warning').length,
        format: 'integer',
      },
      { label: 'Stock Value', value: sum(rows, (row) => row.stockValue), format: 'money' },
    ];
  },
};

const waste: ReportDefinition = {
  type: 'waste',
  title: 'Waste',
  description: 'Stock that left without a sale, by item, reason, staff or day',
  group: 'Inventory',
  icon: 'icon-delete',
  columns: [
    { key: 'label', header: 'Group', format: 'text' },
    { key: 'entryCount', header: 'Entries', format: 'integer', align: 'end' },
    {
      key: 'quantity',
      header: 'Quantity',
      format: 'decimal',
      align: 'end',
      label: (row) =>
        row['unitName']
          ? `${formatDecimal(Number(row['quantity']))} ${String(row['unitName'])}`
          : '-',
    },
    {
      key: 'disputedCount',
      header: 'Disputed',
      format: 'integer',
      align: 'end',
      lowPriority: true,
    },
  ],
  defaultSort: { key: 'quantity', direction: 'desc' },
  filters: ['wasteGroupBy'],
  usesDateRange: true,
  usesSource: false,
  totals: (all) => {
    const rows = rowsOf<WasteReportRowDto>(all);
    return [
      { label: 'Entries', value: sum(rows, (row) => row.entryCount), format: 'integer' },
      { label: 'Disputed', value: sum(rows, (row) => row.disputedCount), format: 'integer' },
    ];
  },
};

const kitchenSpeed: ReportDefinition = {
  type: 'kitchen-speed',
  title: 'Kitchen Speed',
  description: 'How long orders wait, take to make and sit ready, against your target time',
  note: 'Counts orders the kitchen marked Ready. Wait is order to Preparing, Making is Preparing to Ready, Pickup is Ready to Served. Over Target is the share slower than the target set on the Brand page, from the moment the order was taken.',
  group: 'Operations',
  icon: 'icon-coffee',
  columns: [
    { key: 'label', header: 'Group', format: 'text' },
    { key: 'orderCount', header: 'Orders', format: 'integer', align: 'end' },
    { key: 'averageWaitMinutes', header: 'Wait', format: 'minutes', align: 'end' },
    { key: 'averageMakingMinutes', header: 'Making', format: 'minutes', align: 'end' },
    { key: 'averagePickupMinutes', header: 'Pickup', format: 'minutes', align: 'end' },
    { key: 'averageTotalMinutes', header: 'Order to Ready', format: 'minutes', align: 'end' },
    { key: 'overTargetPercent', header: 'Over Target', format: 'percent', align: 'end' },
    { key: 'orderedAt', header: 'Ordered', format: 'dateTime' },
  ],
  defaultSort: null,
  filters: ['kitchenGroupBy'],
  usesDateRange: true,
  usesSource: true,
  totals: (all) => {
    const rows = rowsOf<KitchenSpeedReportRowDto>(all);
    const known = (value: number | null): number => value ?? 0;
    const averageOf = (
      pick: (row: KitchenSpeedReportRowDto) => [number | null, number],
    ): number | null =>
      combineAverages(
        rows.map((row) => {
          const [value, count] = pick(row);
          return { average: value, count };
        }),
      );
    const totalCount = sum(rows, (row) => row.totalCount);
    const wait = averageOf((row) => [row.averageWaitMinutes, row.waitCount]);
    const making = averageOf((row) => [row.averageMakingMinutes, row.makingCount]);
    const pickup = averageOf((row) => [row.averagePickupMinutes, row.pickupCount]);
    const ready = averageOf((row) => [row.averageTotalMinutes, row.totalCount]);
    return [
      { label: 'Orders', value: sum(rows, (row) => row.orderCount), format: 'integer' },
      { label: 'Avg Wait', value: known(wait), format: 'minutes', unavailable: wait === null },
      {
        label: 'Avg Making',
        value: known(making),
        format: 'minutes',
        unavailable: making === null,
      },
      {
        label: 'Avg Pickup',
        value: known(pickup),
        format: 'minutes',
        unavailable: pickup === null,
      },
      {
        label: 'Avg Order to Ready',
        value: known(ready),
        format: 'minutes',
        unavailable: ready === null,
      },
      {
        label: 'Over Target',
        value: overTargetPercent(sum(rows, (row) => row.overTargetCount), totalCount),
        format: 'percent',
        unavailable: totalCount === 0,
      },
    ];
  },
};

const quantityLabel =
  (key: string) =>
  (row: ReportRow): string =>
    `${formatDecimal(Number(row[key]))} ${String(row['unitName'])}`;

const stockVariance: ReportDefinition = {
  type: 'stock-variance',
  title: 'Stock Variance',
  description: 'What the sales say was used against what the shelf shows, from your counts',
  group: 'Inventory',
  icon: 'icon-assignment-turned-in',
  columns: [
    { key: 'itemName', header: 'Item', format: 'text' },
    { key: 'status', header: 'Status', format: 'text' },
    {
      key: 'opening',
      header: 'Opening',
      format: 'decimal',
      align: 'end',
      label: quantityLabel('opening'),
      lowPriority: true,
    },
    {
      key: 'received',
      header: 'Received',
      format: 'decimal',
      align: 'end',
      label: quantityLabel('received'),
      lowPriority: true,
    },
    {
      key: 'theoreticalUsage',
      header: 'Expected Use',
      format: 'decimal',
      align: 'end',
      label: quantityLabel('theoreticalUsage'),
    },
    {
      key: 'waste',
      header: 'Waste',
      format: 'decimal',
      align: 'end',
      label: quantityLabel('waste'),
      lowPriority: true,
    },
    {
      key: 'actualUsage',
      header: 'Actual Use',
      format: 'decimal',
      align: 'end',
      label: quantityLabel('actualUsage'),
    },
    {
      key: 'closing',
      header: 'Closing',
      format: 'decimal',
      align: 'end',
      label: quantityLabel('closing'),
      lowPriority: true,
    },
    {
      key: 'variance',
      header: 'Variance',
      format: 'decimal',
      align: 'end',
      label: quantityLabel('variance'),
    },
    {
      key: 'variancePercent',
      header: 'Variance %',
      format: 'decimal',
      align: 'end',
      label: (row) =>
        row['variancePercent'] == null ? '-' : `${formatDecimal(Number(row['variancePercent']))}%`,
    },
    { key: 'varianceValue', header: 'Variance Value', format: 'money', align: 'end' },
  ],
  defaultSort: null,
  filters: [],
  usesDateRange: true,
  usesSource: false,
  totals: (all) => {
    const rows = rowsOf<StockVarianceReportRowDto>(all);
    return [
      { label: 'Items', value: rows.length, format: 'integer' },
      {
        label: 'To Check',
        value: rows.filter((row) => row.status === 'Check').length,
        format: 'integer',
      },
      {
        label: 'Not Counted',
        value: rows.filter((row) => row.status === 'Not counted').length,
        format: 'integer',
      },
      {
        label: 'Variance Value',
        value: sum(rows, (row) => row.varianceValue ?? 0),
        format: 'money',
      },
    ];
  },
};

export function formatDecimal(value: number): string {
  return value.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

const SUM_KEYS = new Set([
  'grossSales',
  'discounts',
  'seniorPwdDiscounts',
  'refundedAmount',
  'netSales',
  'orderCount',
  'tipsTotal',
  'voidCancelledCount',
  'quantitySold',
  'revenue',
  'revenuePercent',
  'totalAmount',
  'tips',
  'totalPercent',
  'totalRevenue',
  'tipsReceived',
  'uses',
  'discountGiven',
  'totalSpent',
  'loyaltyPoints',
  'amount',
  'acceptedCount',
  'rejectedCount',
  'awaitingCount',
  'pickupCount',
  'deliveryCount',
  'stockValue',
  'cost',
  'grossProfit',
  'theoreticalProfit',
  'wasteCost',
  'countVariance',
  'expenses',
  'operatingProfit',
  'actualProfit',
]);

// Columns that can be left out on narrower screens because the cards and exports still show them.
const LOW_PRIORITY_KEYS = new Set([
  'subCategoryName',
  'voidCancelledCount',
  'staffVoidRate',
  'voidedBy',
  'approvedByName',
  'loyaltyPoints',
  'rejectionReasons',
  'pickupCount',
  'deliveryCount',
  'awaitingCount',
  'averageMinutesToReady',
  'criticalQuantity',
  'costPrice',
  'tipsTotal',
  'orderedAt',
]);

// An average over the rows is the total of its amount over the total of its count, never the average of averages.
const AVERAGE_TOTALS: Partial<Record<ReportType, Record<string, [string, string]>>> = {
  'daily-sales': { averageOrderValue: ['netSales', 'orderCount'] },
  staff: { averageOrderValue: ['totalRevenue', 'orderCount'] },
  customers: { averageOrderValue: ['totalSpent', 'orderCount'] },
};

const NO_TOTAL_ROW: ReadonlySet<ReportType> = new Set<ReportType>(['daily-close']);

function withTotals(definition: ReportDefinition): ReportDefinition {
  const averages = AVERAGE_TOTALS[definition.type] ?? {};
  return {
    ...definition,
    columns: definition.columns.map((column) => {
      const pair = averages[column.key];
      const total = NO_TOTAL_ROW.has(definition.type)
        ? undefined
        : pair
          ? (rows: readonly ReportRow[]): number =>
              average(columnSum(rows, pair[0]), columnSum(rows, pair[1]))
          : SUM_KEYS.has(column.key)
            ? (rows: readonly ReportRow[]): number => columnSum(rows, column.key)
            : undefined;
      return {
        ...column,
        total: column.total ?? total,
        lowPriority: LOW_PRIORITY_KEYS.has(column.key),
      };
    }),
  };
}

// A gross profit row read as a profit row: net sales are the revenue and the actual profit is the profit.
function profitRowsOf(rows: readonly ReportRow[]): ProfitRow[] {
  return rowsOf<GrossProfitReportRowDto>(rows).map((row) => ({
    revenue: row.netSales,
    cost: row.cost,
    grossProfit: row.actualProfit,
    costStatus: row.costStatus,
  }));
}

// A profit and loss row read as a profit row: the operating profit is the profit, so the margin is on operating profit.
function operatingRowsOf(rows: readonly ReportRow[]): ProfitRow[] {
  return rowsOf<ProfitLossReportRowDto>(rows).map((row) => ({
    revenue: row.netSales,
    cost: row.cost,
    grossProfit: row.operatingProfit,
    costStatus: row.costStatus,
  }));
}

function columnSum(rows: readonly ReportRow[], key: string): number {
  return sumAmounts(rows.map((row) => Number(row[key] ?? 0)));
}

export const REPORT_DEFINITIONS: readonly ReportDefinition[] = [
  dailyClose,
  dailySales,
  seniorPwd,
  grossProfit,
  profitLoss,
  categorySales,
  payments,
  hourly,
  productSales,
  productMargin,
  menuEngineering,
  promotions,
  staff,
  customers,
  voids,
  customerLinks,
  kitchenSpeed,
  stockStatus,
  waste,
  stockVariance,
].map(withTotals);

export function findReportDefinition(type: ReportType): ReportDefinition {
  return REPORT_DEFINITIONS.find((definition) => definition.type === type) ?? REPORT_DEFINITIONS[1];
}
