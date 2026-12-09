import type { GatedFeatureKey } from '@shared/calculations/plan-features';
import catalogJson from './permission-catalog.json';

export const Permissions = {
  OrdersRead: 'orders.read',
  OrdersWrite: 'orders.write',
  OrdersOverride: 'orders.override',
  OrdersVoidDirect: 'orders.void.direct',
  OrdersVoidApprove: 'orders.void.approve',
  OrdersSeniorPwdApply: 'orders.seniorpwd.apply',
  OrdersSyncPolicy: 'orders.sync.policy',
  ChatRead: 'chat.read',
  ChatWrite: 'chat.write',
  OrderLinksManage: 'orderlinks.manage',
  KitchenRead: 'kitchen.read',
  KitchenUpdate: 'kitchen.update',
  CustomersRead: 'customers.read',
  CustomersWrite: 'customers.write',
  ProductsRead: 'products.read',
  ProductsWrite: 'products.write',
  ProductsWriteBranch: 'products.write.branch',
  ItemsRead: 'items.read',
  ItemsWrite: 'items.write',
  InventoryCostsRead: 'inventory.costs.read',
  InventoryCostsWrite: 'inventory.costs.write',
  StockRead: 'stock.read',
  StockWrite: 'stock.write',
  PurchasingRead: 'purchasing.read',
  PurchasingWrite: 'purchasing.write',
  SuppliersRead: 'suppliers.read',
  SuppliersWrite: 'suppliers.write',
  StockWasteRecord: 'stock.waste.record',
  StockWasteReview: 'stock.waste.review',
  WasteReasonsRead: 'wastereasons.read',
  WasteReasonsManage: 'wastereasons.manage',
  RefundReasonsRead: 'refundreasons.read',
  RefundReasonsManage: 'refundreasons.manage',
  BranchesRead: 'branches.read',
  BranchesManage: 'branches.manage',
  ExpensesRead: 'expenses.read',
  ExpensesWrite: 'expenses.write',
  PromotionsRead: 'promotions.read',
  PromotionsWrite: 'promotions.write',
  DashboardRead: 'dashboard.read',
  ReportsRead: 'reports.read',
  ReportsGenerate: 'reports.generate',
  UsersRead: 'users.read',
  UsersWrite: 'users.write',
  RolesManage: 'roles.manage',
  BrandManage: 'brand.manage',
  SubscriptionBilling: 'subscription.billing',
  AuditRead: 'audit.read',
  SchemaScriptsRead: 'schemascripts.read',
} as const;

export type PermissionKey = (typeof Permissions)[keyof typeof Permissions];

export interface PermissionDefinition {
  readonly key: PermissionKey;
  readonly area: string;
  readonly label: string;
  readonly description: string;
  readonly feature: GatedFeatureKey;
  readonly requires: readonly PermissionKey[];
}

export const PermissionCatalog: readonly PermissionDefinition[] =
  catalogJson.catalog as readonly PermissionDefinition[];

export const SystemRolePermissions: Readonly<Record<string, readonly PermissionKey[]>> =
  catalogJson.systemRoles as Record<string, PermissionKey[]>;

export const PolicyPermissions: Readonly<Record<string, readonly PermissionKey[]>> =
  catalogJson.policies as Record<string, PermissionKey[]>;

export const SetupPermissions: readonly PermissionKey[] = [
  Permissions.ProductsRead,
  Permissions.WasteReasonsManage,
  Permissions.RefundReasonsManage,
  Permissions.SuppliersRead,
];

export const ProductEditPermissions: readonly PermissionKey[] = [
  Permissions.ProductsWrite,
  Permissions.ProductsWriteBranch,
];

export const ManagementMenuPermissions: readonly PermissionKey[] = [
  Permissions.ProductsRead,
  Permissions.CustomersRead,
  Permissions.UsersRead,
  Permissions.RolesManage,
  Permissions.PromotionsRead,
  Permissions.ReportsRead,
  Permissions.ExpensesRead,
  Permissions.BranchesRead,
  ...SetupPermissions,
  Permissions.BrandManage,
  Permissions.SubscriptionBilling,
  Permissions.OrdersSyncPolicy,
  Permissions.AuditRead,
  Permissions.SchemaScriptsRead,
];

// A read-only "sign in as" session keeps only the keys that look at things (the API applies the same rule).
export function keepReadPermissions(keys: Iterable<PermissionKey>): PermissionKey[] {
  return Array.from(keys).filter((key) => key.endsWith('.read'));
}
