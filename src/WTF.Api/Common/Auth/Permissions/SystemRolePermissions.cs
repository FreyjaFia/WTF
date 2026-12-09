namespace WTF.Api.Common.Auth.Permissions;

public static class SystemRolePermissions
{
    public static readonly IReadOnlyDictionary<string, string[]> Bundles = new Dictionary<string, string[]>
    {
        [AppRoles.Owner] = [.. PermissionCatalog.All.Select(p => p.Key)],
        [AppRoles.Admin] =
        [
            "orders.read",
            "orders.write",
            PermissionKeys.OrdersOverride,
            PermissionKeys.OrdersSeniorPwdApply,
            "chat.read",
            "chat.write",
            PermissionKeys.KitchenRead,
            PermissionKeys.KitchenUpdate,
            "orderlinks.manage",
            "customers.read",
            "customers.write",
            "products.read",
            "products.write",
            PermissionKeys.ProductsWriteBranch,
            "items.read",
            "items.write",
            "inventory.costs.read",
            "inventory.costs.write",
            "stock.read",
            "stock.write",
            "purchasing.read",
            "purchasing.write",
            "suppliers.read",
            "suppliers.write",
            "stock.waste.record",
            "stock.waste.review",
            "wastereasons.read",
            "wastereasons.manage",
            "expenses.read",
            "expenses.write",
            "promotions.read",
            "promotions.write",
            "dashboard.read",
            "reports.read",
            "reports.generate",
            "users.read",
            "users.write",
            "brand.manage",
            "subscription.billing",
            "branches.read",
            "refundreasons.read",
            "refundreasons.manage",
            PermissionKeys.OrdersVoidDirect,
            PermissionKeys.OrdersVoidApprove
        ],
        [AppRoles.AdminViewer] =
        [
            "orders.read",
            "chat.read",
            "customers.read",
            "products.read",
            "items.read",
            "inventory.costs.read",
            "stock.read",
            "purchasing.read",
            "suppliers.read",
            "wastereasons.read",
            "expenses.read",
            "promotions.read",
            "dashboard.read",
            "reports.read",
            "users.read",
            "branches.read",
            "refundreasons.read"
        ],
        [AppRoles.Cashier] =
        [
            "orders.read",
            "orders.write",
            PermissionKeys.OrdersSeniorPwdApply,
            "chat.read",
            "chat.write",
            PermissionKeys.KitchenRead,
            PermissionKeys.KitchenUpdate,
            "orderlinks.manage",
            "customers.write",
            "stock.waste.record",
            "wastereasons.read",
            "refundreasons.read"
        ],
        [AppRoles.ItemManager] =
        [
            "items.read",
            "items.write"
        ],
        [AppRoles.StockManager] =
        [
            "items.read",
            "stock.read",
            "stock.write",
            "purchasing.read",
            "purchasing.write",
            "suppliers.read",
            "suppliers.write",
            "stock.waste.record",
            "wastereasons.read"
        ],
        [AppRoles.Kitchen] =
        [
            PermissionKeys.KitchenRead,
            PermissionKeys.KitchenUpdate
        ]
    };

    public static string[] RolesWith(string permission) =>
        [.. Bundles.Where(b => b.Value.Contains(permission)).Select(b => b.Key)];
}
