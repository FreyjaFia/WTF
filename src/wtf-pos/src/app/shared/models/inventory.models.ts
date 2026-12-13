import type { PriceHistoryEntryDto } from './price-history.models';

export interface ItemDto {
  id: string;
  name: string;
  sku?: string | null;
  barcode?: string | null;
  unitName: string;
  stockUnitName?: string | null;
  unitsPerStockUnit?: number | null;
  currentQuantity: number;
  costPrice?: number | null;
  averageCost?: number | null;
  yieldPercent?: number;
  usableCost?: number | null;
  warningQuantity?: number | null;
  criticalQuantity?: number | null;
  isActive: boolean;
  allowNegativeStock: boolean;
  wasteApprovalLimit?: number | null;
  createdAt: string;
  createdBy: string;
  updatedAt?: string | null;
  updatedBy?: string | null;
  priceHistory: ItemPriceHistoryDto[];
  productLinks: ProductItemLinkDto[];
  recentMovements: StockMovementDto[];
  branchStocks?: ItemBranchStockDto[] | null;
  parLevel?: number | null;
}

export interface ItemBranchStockDto {
  branchId: string;
  branchCode: string;
  branchName: string;
  quantity: number;
  status: string;
  warningQuantity?: number | null;
  criticalQuantity?: number | null;
  parLevel?: number | null;
  costPrice?: number | null;
  isStocked?: boolean;
}

export interface ItemBranchSettingInputDto {
  branchId: string;
  warningQuantity: number | null;
  criticalQuantity: number | null;
  parLevel: number | null;
  costPrice: number | null;
}

export interface ItemPriceHistoryDto extends PriceHistoryEntryDto {
  itemId: string;
}

export interface ProductItemLinkDto {
  id: string;
  productId: string;
  productName: string;
  productCode: string;
  itemId: string;
  quantityPerSale: number;
  allowancePercent?: number;
  replacesItemId?: string | null;
  replacesItemName?: string | null;
  isActive: boolean;
  productIsActive?: boolean;
}

export interface ProductItemLinkAssignmentDto {
  productId: string;
  quantityPerSale: number;
  allowancePercent?: number;
  replacesItemId?: string | null;
  isActive?: boolean;
}

export interface RecipeCostLineDto {
  linkId: string;
  itemId: string;
  itemName: string;
  unitName: string;
  quantityPerSale: number;
  allowancePercent: number;
  replacesItemId: string | null;
  replacesItemName: string | null;
  effectiveQuantity: number;
  unitCost: number | null;
  lineCost: number | null;
}

export interface RecipeCostDto {
  productId: string;
  productName: string;
  price: number;
  isAddOn: boolean;
  lines: RecipeCostLineDto[];
  suppliesCost: number;
  totalCost: number;
  unknownCostCount: number;
  margin: number;
  marginPercent: number | null;
  subCategoryName?: string | null;
}

export interface StockMovementDto {
  id: string;
  itemId: string;
  movementType: string;
  quantityDelta: number;
  quantityBefore: number;
  quantityAfter: number;
  unitCost?: number | null;
  referenceType?: string | null;
  referenceId?: string | null;
  notes?: string | null;
  createdAt: string;
  createdBy: string;
  createdByName: string;
  productId?: string | null;
  productName?: string | null;
  orderNumber?: number | null;
  branchId?: string | null;
  branchCode?: string | null;
}

export interface PagedStockMovementsDto {
  items: StockMovementDto[];
  totalCount: number;
  page?: number;
  pageSize?: number;
}

export interface OrderStockMovementDto {
  id: string;
  itemId: string;
  itemName: string;
  unitName: string;
  productId?: string | null;
  productName?: string | null;
  movementType: string;
  quantityDelta: number;
  quantityBefore: number;
  quantityAfter: number;
  notes?: string | null;
  createdAt: string;
}

export interface CreateItemDto {
  name: string;
  sku?: string | null;
  barcode?: string | null;
  unitName: string;
  stockUnitName?: string | null;
  unitsPerStockUnit?: number | null;
  startingQuantity: number;
  costPrice?: number | null;
  yieldPercent?: number | null;
  warningQuantity?: number | null;
  criticalQuantity?: number | null;
  allowNegativeStock?: boolean;
  wasteApprovalLimit?: number | null;
  isActive: boolean;
}

export interface UpdateItemDto {
  id: string;
  name: string;
  sku?: string | null;
  barcode?: string | null;
  unitName: string;
  stockUnitName?: string | null;
  unitsPerStockUnit?: number | null;
  costPrice?: number | null;
  yieldPercent?: number | null;
  warningQuantity?: number | null;
  criticalQuantity?: number | null;
  allowNegativeStock?: boolean;
  wasteApprovalLimit?: number | null;
  isActive: boolean;
}

export interface AddItemStockDto {
  itemId: string;
  quantity: number;
  unitCost?: number | null;
  notes?: string | null;
}

export const STOCK_ADJUSTMENT_REASONS = [
  'Count correction',
  'Damaged or spoiled',
  'Lost',
  'Other',
] as const;

export interface AdjustItemStockDto {
  itemId: string;
  countedQuantity?: number | null;
  expectedQuantity?: number | null;
  quantityChange?: number | null;
  reason: string;
  notes?: string | null;
}

export type ProductCoverageStatus = 'Covered' | 'Partial' | 'Missing';

export interface ProductCoverageDto {
  productId: string;
  name: string;
  code: string;
  status: ProductCoverageStatus;
  missingOptions: string[];
}

export interface ProductIngredientsRowDto extends ProductCoverageDto {
  price: number;
  ingredientCount: number;
  cost: number | null;
  unknownCostCount: number;
  margin: number | null;
  marginPercent: number | null;
  subCategoryName?: string | null;
}

export interface ProductIngredientsDto {
  ready: number;
  partial: number;
  missing: number;
  showsCosts: boolean;
  products: ProductIngredientsRowDto[];
}

export type StockAttentionLevel = 'Warning' | 'Critical' | 'OutOfStock';

export interface StockAttentionItemDto {
  id: string;
  name: string;
  unitName: string;
  currentQuantity: number;
  warningQuantity: number | null;
  criticalQuantity: number | null;
  status: StockAttentionLevel;
  allowNegativeStock: boolean;
  productCount: number;
  salesCovered: number;
  branchId?: string | null;
  branchName?: string | null;
}

export interface StockAttentionDto {
  items: StockAttentionItemDto[];
  outCount: number;
  criticalCount: number;
  warningCount: number;
  totalCount: number;
}

export interface StockLimitItemDto {
  id: string;
  name: string;
  unitName: string;
  balance: number;
}

export interface StockLimitLinkDto {
  productId: string;
  itemId: string;
  quantityPerSale: number;
  replacesItemId?: string | null;
}

export interface StockLimitSizeAmountDto {
  productId: string;
  sizeProductId: string;
  itemId: string;
  quantity: number;
}

export interface PosStockLimitsDto {
  items: StockLimitItemDto[];
  links: StockLimitLinkDto[];
  sizeAmounts?: StockLimitSizeAmountDto[];
  asOf: string;
}

export interface AlertRecipientDto {
  userId: string;
  name: string;
  role: string;
}

export interface ItemAlertRecipientsDto {
  selectedUserIds: string[];
  candidates: AlertRecipientDto[];
  defaultDescription: string;
}

export interface ProductIngredientSizeDto {
  productId: string;
  name: string;
}

export interface ProductIngredientAddOnOptionDto {
  productId: string;
  name: string;
  isSize: boolean;
  addOnType?: number;
  price?: number;
  links?: ProductIngredientOptionLinkDto[];
}

export interface ProductIngredientOptionLinkDto {
  itemId: string;
  itemName: string;
  unitName: string;
  quantityPerSale: number;
  allowancePercent: number;
  replacesItemId?: string | null;
  unitCost?: number | null;
}

export interface ProductIngredientSizeAmountDto {
  sizeProductId: string;
  quantity: number;
}

export interface ProductIngredientLineDto {
  linkId: string;
  itemId: string;
  itemName: string;
  unitName: string;
  quantityPerSale: number;
  allowancePercent: number;
  replacesItemId: string | null;
  replacesItemName: string | null;
  unitCost: number | null;
  lineCost: number | null;
  sizeAmounts?: ProductIngredientSizeAmountDto[];
}

export interface ProductIngredientsEditDto {
  productId: string;
  name: string;
  price: number;
  isAddOn: boolean;
  showsCosts: boolean;
  suppliesCost: number | null;
  lines: ProductIngredientLineDto[];
  totalCost: number | null;
  unknownCostCount: number;
  margin: number | null;
  marginPercent: number | null;
  sizes?: ProductIngredientSizeDto[];
  addOnOptions?: ProductIngredientAddOnOptionDto[];
}

export interface ProductIngredientInputDto {
  itemId: string;
  quantityPerSale: number;
  allowancePercent: number;
  replacesItemId: string | null;
  sizeAmounts?: ProductIngredientSizeAmountDto[];
}

export interface BulkIngredientLineDto {
  itemId: string;
  quantityPerSale: number;
  allowancePercent: number;
}

export interface BulkAddSkippedDto {
  productId: string;
  productName: string;
  itemName: string;
}

export interface BulkAddIngredientsResultDto {
  added: number;
  skipped: BulkAddSkippedDto[];
}
