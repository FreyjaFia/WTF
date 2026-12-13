import type { PriceHistoryEntryDto } from './price-history.models';

export function formatSubCategoryName(name: string | null | undefined): string {
  return name ? name.replace(/^Non(?=[A-Z])/, 'Non-') : '';
}

export const ADD_ON_TYPE_ORDER: Record<number, number> = {
  1: 0,
  2: 1,
  5: 2,
  3: 3,
  4: 4,
};

export function applyAddOnTypeOrder(types: { id: number; sortOrder: number }[]): void {
  const sorted = [...types].sort((a, b) => a.sortOrder - b.sortOrder || a.id - b.id);
  for (const key of Object.keys(ADD_ON_TYPE_ORDER)) {
    delete ADD_ON_TYPE_ORDER[Number(key)];
  }

  sorted.forEach((type, index) => {
    ADD_ON_TYPE_ORDER[type.id] = index;
  });
}

export interface ProductPriceHistoryDto extends PriceHistoryEntryDto {
  productId: string;
}

export interface ProductDto {
  id: string;
  name: string;
  code: string;
  description?: string | null;
  price: number;
  category: number;
  subCategory?: number | null;
  isAddOn: boolean;
  isActive: boolean;
  createdAt: string;
  createdBy: string;
  updatedAt?: string | null;
  updatedBy?: string | null;
  imageUrl?: string | null;
  priceHistory: ProductPriceHistoryDto[];
  addOnCount: number;
  overridePrice?: number | null;
  /** False for merchandise or retail items the Senior / PWD discount does not cover. Missing means eligible. */
  isSeniorPwdEligible?: boolean;
  /** Branches that sell the product. Missing or empty means every branch. */
  soldAtBranchIds?: string[] | null;
  // True while a starter-menu product waits for Publish menu; the list shows "Hidden" rather than "Inactive".
  isStarterHidden?: boolean;
}

export interface ProductListDto {
  products: ProductDto[];
  totalCount: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

export interface CreateProductDto {
  name: string;
  code: string;
  description?: string | null;
  price: number;
  category: number;
  subCategory?: number | null;
  isAddOn: boolean;
  isActive: boolean;
  isSeniorPwdEligible?: boolean;
  soldAtBranchIds?: string[] | null;
}

export interface UpdateProductDto {
  id: string;
  name: string;
  code: string;
  description?: string | null;
  price: number;
  category: number;
  subCategory?: number | null;
  isAddOn: boolean;
  isActive: boolean;
  isSeniorPwdEligible?: boolean;
}

export interface ProductAddOnAssignmentDto {
  addOnId: string;
  addOnType: number;
}

export interface AddOnProductAssignmentDto {
  productId: string;
  addOnType: number;
}

export interface AddOnGroupDto {
  type: number;
  displayName: string;
  options: ProductDto[];
  isRequired?: boolean;
  minSelect?: number;
  maxSelect?: number;
  defaultAddOnId?: string | null;
}

export interface ProductAddOnPriceOverrideDto {
  productId: string;
  addOnId: string;
  price: number;
  isActive: boolean;
}

export interface ProductBranchPriceRowDto {
  branchId: string;
  branchName: string;
  branchCode: string;
  isMain: boolean;
  price: number | null;
  effectivePrice: number;
}

export interface ProductBranchPricesDto {
  productId: string;
  productName: string;
  shopPrice: number;
  branches: ProductBranchPriceRowDto[];
}

export interface ProductBranchPriceInputDto {
  branchId: string;
  price: number | null;
}

export interface ProductSoldAtRowDto {
  branchId: string;
  branchName: string;
  branchCode: string;
  isMain: boolean;
  isSoldHere: boolean;
}

export interface ProductSoldAtDto {
  productId: string;
  productName: string;
  isAllBranches: boolean;
  canChange: boolean;
  canSellEverywhere: boolean;
  branches: ProductSoldAtRowDto[];
}

export interface ProductSoldAtInputDto {
  isAllBranches: boolean;
  branchIds: string[] | null;
}

export interface CreateProductAddOnPriceOverrideDto {
  productId: string;
  addOnId: string;
  price: number;
  isActive?: boolean;
}

export interface UpdateProductAddOnPriceOverrideDto {
  productId: string;
  addOnId: string;
  price: number;
  isActive?: boolean;
}
