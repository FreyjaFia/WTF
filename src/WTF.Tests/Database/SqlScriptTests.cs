using Microsoft.EntityFrameworkCore;
using System.Text.RegularExpressions;
using WTF.Api.Features.Orders.Enums;
using WTF.Domain.Data;
using WTF.Domain.Entities;
using WTF.Domain.Tenancy;
using WTF.Tests.Infrastructure;

namespace WTF.Tests.Database;

public class SqlScriptTests
{
    private const string SeniorPwdAudit = "20261201_audit_senior_pwd_role_grants.sql";
    private const string PlanCatalogRepair = "20261202_repair_plan_catalog_role_copy.sql";
    private const string QuantityCheck = "20261203_add_order_item_quantity_check.sql";
    private const string ItemBranchStocked = "20270109_add_item_branch_stocked.sql";
    private const string NotificationBranch = "20270110_add_notification_branch.sql";

    private static readonly Guid TenantId = TenantDefaults.DefaultTenantId;
    private static int _nextRoleId = 1000;

    [SqlFact]
    public async Task ItemBranchStocked_AddsTheColumnOnce_EveryOldRowStaysStocked_AndTheIndexExists()
    {
        await using var database = await SqlTestDatabase.CreateAsync();
        var user = await SqlSeed.UserAsync(database);
        await using (var seed = database.CreateContext())
        {
            var branchId = await seed.Branches.IgnoreQueryFilters().Where(b => b.IsMain).Select(b => b.Id).FirstAsync();
            var item = new Item { Id = Guid.NewGuid(), Name = "Oat Milk", UnitName = "liter", IsActive = true, CreatedAt = DateTime.UtcNow, CreatedBy = user.Id };
            seed.Items.Add(item);
            await seed.SaveChangesAsync();
            seed.ItemBranchStocks.Add(new ItemBranchStock { Id = Guid.NewGuid(), TenantId = item.TenantId, ItemId = item.Id, BranchId = branchId, CurrentQuantity = 12m });
            await seed.SaveChangesAsync();
            await seed.Database.ExecuteSqlRawAsync("DROP INDEX IX_ItemBranchStocks_Tenant_Branch_Stocked ON dbo.ItemBranchStocks");
            await seed.Database.ExecuteSqlRawAsync("ALTER TABLE dbo.ItemBranchStocks DROP CONSTRAINT DF_ItemBranchStock_IsStocked");
            await seed.Database.ExecuteSqlRawAsync("ALTER TABLE dbo.ItemBranchStocks DROP COLUMN IsStocked");
        }

        await RunAsync(database, ItemBranchStocked);
        await RunAsync(database, ItemBranchStocked);

        await using var db = database.CreateContext();
        var row = await db.ItemBranchStocks.IgnoreQueryFilters().SingleAsync();
        row.IsStocked.ShouldBeTrue();
        row.CurrentQuantity.ShouldBe(12m);
        (await db.Database.SqlQueryRaw<int>("SELECT COUNT(*) AS Value FROM sys.indexes WHERE name = 'IX_ItemBranchStocks_Tenant_Branch_Stocked'").SingleAsync()).ShouldBe(1);

        // A row written by code that does not know the column (an API that was not deployed yet) is a stocked row.
        await db.Database.ExecuteSqlRawAsync(
            "INSERT INTO dbo.ItemBranchStocks (TenantId, ItemId, BranchId, CurrentQuantity, LastAlertStatus) SELECT TenantId, ItemId, BranchId, 0, 0 FROM dbo.ItemBranchStocks WHERE 1 = 0");
    }

    [SqlFact]
    public async Task NotificationBranch_FillsRecentAndUnreadRowsOnce_AndLeavesTheRestEmpty()
    {
        await using var database = await SqlTestDatabase.CreateAsync();
        var user = await SqlSeed.UserAsync(database);
        Guid branchId;
        Guid orderId;
        await using (var seed = database.CreateContext())
        {
            branchId = await seed.Branches.IgnoreQueryFilters().Where(b => b.IsMain).Select(b => b.Id).FirstAsync();
            var order = new Order { Id = Guid.NewGuid(), CreatedAt = DateTime.UtcNow, CreatedBy = user.Id, StatusId = (int)OrderStatusEnum.Completed };
            seed.Orders.Add(order);
            await seed.SaveChangesAsync();
            orderId = order.Id;
            var now = DateTime.UtcNow;
            seed.Notifications.AddRange(
                new Notification { UserId = user.Id, Kind = "OrderCreated", Title = "New order", Body = "b", SubjectId = orderId, CreatedAt = now },
                new Notification { UserId = user.Id, Kind = "StockAlert", Title = "Low", Body = "b", Data = $"{{\"status\":1,\"branchId\":\"{branchId}\"}}", CreatedAt = now },
                new Notification { UserId = user.Id, Kind = "OrderCreated", Title = "Old and read", Body = "b", SubjectId = orderId, CreatedAt = now.AddDays(-90), ReadAt = now.AddDays(-89) },
                new Notification { UserId = user.Id, Kind = "Subscription", Title = "Ends soon", Body = "b", CreatedAt = now });
            await seed.SaveChangesAsync();
            await seed.Database.ExecuteSqlRawAsync("ALTER TABLE dbo.Notifications DROP CONSTRAINT FK_Notifications_Branches");
            await seed.Database.ExecuteSqlRawAsync("DROP INDEX IX_Notifications_BranchId ON dbo.Notifications");
            await seed.Database.ExecuteSqlRawAsync("ALTER TABLE dbo.Notifications DROP COLUMN BranchId");
            await seed.Database.ExecuteSqlRawAsync("DROP INDEX IX_PurchaseOrders_Tenant_Branch_Status_Created ON dbo.PurchaseOrders");
        }

        await RunAsync(database, NotificationBranch);
        await RunAsync(database, NotificationBranch);

        await using var db = database.CreateContext();
        var rows = await db.Notifications.IgnoreQueryFilters().ToListAsync();
        rows.Single(n => n.Title == "New order").BranchId.ShouldBe(branchId);
        rows.Single(n => n.Title == "Low").BranchId.ShouldBe(branchId);
        rows.Single(n => n.Title == "Old and read").BranchId.ShouldBeNull();
        rows.Single(n => n.Title == "Ends soon").BranchId.ShouldBeNull();
        (await db.Database.SqlQueryRaw<int>("SELECT COUNT(*) AS Value FROM sys.indexes WHERE name = 'IX_PurchaseOrders_Tenant_Branch_Status_Created'").SingleAsync()).ShouldBe(1);
    }

    [SqlFact]
    public async Task SeniorPwdAudit_ListsRolesWithoutOverride_ChangesNoPermission_AndRunsOnce()
    {
        await using var database = await SqlTestDatabase.CreateAsync();
        var withOverride = await AddRoleAsync(database, "Lead", "orders.write", "orders.seniorpwd.apply", "orders.override");
        var without = await AddRoleAsync(database, "Cashier2", "orders.write", "orders.seniorpwd.apply");
        var plain = await AddRoleAsync(database, "Viewer", "orders.read");

        await RunAsync(database, SeniorPwdAudit);
        await RunAsync(database, SeniorPwdAudit);

        await using var db = database.CreateContext();
        var reviews = await db.PlatformAuditLogs.Where(a => a.Action == "SeniorPwdRoleGrantReview").ToListAsync();
        reviews.Count(a => a.TenantId == TenantId).ShouldBe(1);
        reviews.Single(a => a.TenantId == TenantId).Details!.ShouldContain("Cashier2");
        reviews.Count.ShouldBe(2);
        (await Keys(db, without)).ShouldBe(["orders.seniorpwd.apply", "orders.write"]);
        (await Keys(db, withOverride)).Count.ShouldBe(3);
        (await Keys(db, plain)).ShouldBe(["orders.read"]);
    }

    [SqlFact]
    public async Task PlanCatalogRepair_WhenNeitherHalfRan_CopiesAndWritesMarker()
    {
        await using var database = await SqlTestDatabase.CreateAsync();
        var role = await AddRoleAsync(database, "Stocker", "stock.read", "orders.write");

        await RunAsync(database, PlanCatalogRepair);
        await RunAsync(database, PlanCatalogRepair);

        await using var db = database.CreateContext();
        (await Keys(db, role)).ShouldBe(["chat.write", "orders.write", "purchasing.read", "stock.read"]);
        (await db.PlatformAuditLogs.CountAsync(a => a.Action == "PlanFeatureCatalogRoleCopy")).ShouldBe(1);
    }

    [SqlFact]
    public async Task PlanCatalogRepair_WhenCopyRanWithoutMarker_OnlyWritesMarker()
    {
        await using var database = await SqlTestDatabase.CreateAsync();
        var copied = await AddRoleAsync(database, "Stocker", "stock.read", "purchasing.read");
        var removedByShop = await AddRoleAsync(database, "Chatless", "orders.read");

        await RunAsync(database, PlanCatalogRepair);

        await using var db = database.CreateContext();
        (await Keys(db, copied)).ShouldBe(["purchasing.read", "stock.read"]);
        (await Keys(db, removedByShop)).ShouldBe(["orders.read"]);
        (await db.PlatformAuditLogs.CountAsync(a => a.Action == "PlanFeatureCatalogRoleCopy")).ShouldBe(1);
    }

    [SqlFact]
    public async Task PlanCatalogRepair_WhenMarkerExists_ChangesNothing()
    {
        await using var database = await SqlTestDatabase.CreateAsync();
        var role = await AddRoleAsync(database, "Stocker", "stock.read");
        await using (var seed = database.CreateContext())
        {
            seed.PlatformAuditLogs.Add(new PlatformAuditLog { Id = Guid.NewGuid(), Action = "PlanFeatureCatalogRoleCopy", Timestamp = DateTime.UtcNow });
            await seed.SaveChangesAsync();
        }

        await RunAsync(database, PlanCatalogRepair);

        await using var db = database.CreateContext();
        (await Keys(db, role)).ShouldBe(["stock.read"]);
        (await db.PlatformAuditLogs.CountAsync(a => a.Action == "PlanFeatureCatalogRoleCopy")).ShouldBe(1);
    }

    [SqlFact]
    public async Task QuantityCheck_ClampsExistingRowsOnce_RecordsThem_AndAddsTrustedConstraint()
    {
        await using var database = await SqlTestDatabase.CreateAsync();
        var user = await SqlSeed.UserAsync(database);
        var product = await SqlSeed.ProductAsync(database, user.Id, "Latte", 100m);

        await using (var seed = database.CreateContext(new FixedTenant(TenantId)))
        {
            await seed.Database.ExecuteSqlRawAsync("ALTER TABLE dbo.OrderItems DROP CONSTRAINT CK_OrderItems_Quantity_Range");
            var order = new Order { Id = Guid.NewGuid(), CreatedAt = DateTime.UtcNow, CreatedBy = user.Id, StatusId = (int)OrderStatusEnum.Completed };
            seed.Orders.Add(order);
            await seed.SaveChangesAsync();
            foreach (var quantity in new[] { 2, 1, 5 })
            {
                seed.OrderItems.Add(new OrderItem { Id = Guid.NewGuid(), OrderId = order.Id, ProductId = product.Id, Quantity = quantity });
            }

            await seed.SaveChangesAsync();
            await seed.Database.ExecuteSqlRawAsync("UPDATE dbo.OrderItems SET Quantity = 0 WHERE Quantity = 1");
            await seed.Database.ExecuteSqlRawAsync("UPDATE dbo.OrderItems SET Quantity = 12000 WHERE Quantity = 5");
        }

        await RunAsync(database, QuantityCheck);
        await RunAsync(database, QuantityCheck);

        await using var db = database.CreateContext(new FixedTenant(TenantId));
        (await db.OrderItems.Select(i => i.Quantity).OrderBy(q => q).ToListAsync()).ShouldBe([1, 2, 9999]);
        (await db.Orders.CountAsync()).ShouldBe(1);
        (await db.PlatformAuditLogs.CountAsync(a => a.Action == "OrderItemQuantityClamped")).ShouldBe(2);
        var notTrusted = await db.Database
            .SqlQueryRaw<int>("SELECT CAST(is_not_trusted AS int) AS Value FROM sys.check_constraints WHERE name = 'CK_OrderItems_Quantity_Range'")
            .ToListAsync();
        notTrusted.ShouldBe([0]);
    }

    private static async Task RunAsync(SqlTestDatabase database, string scriptName)
    {
        var path = Path.Combine(FindSqlFolder(), scriptName);
        var text = await File.ReadAllTextAsync(path);

        await using var db = database.CreateContext();
        foreach (var batch in Regex.Split(text, @"^\s*GO\s*$", RegexOptions.Multiline | RegexOptions.IgnoreCase))
        {
            if (!string.IsNullOrWhiteSpace(batch))
            {
                await db.Database.ExecuteSqlRawAsync(batch);
            }
        }
    }

    private static string FindSqlFolder()
    {
        var directory = new DirectoryInfo(AppContext.BaseDirectory);
        while (directory is not null)
        {
            var candidate = Path.Combine(directory.FullName, "tools", "sql");
            if (Directory.Exists(candidate))
            {
                return candidate;
            }

            directory = directory.Parent;
        }

        throw new DirectoryNotFoundException("tools/sql was not found above the test output folder.");
    }

    private static async Task<int> AddRoleAsync(SqlTestDatabase database, string name, params string[] keys)
    {
        await using var db = database.CreateContext();
        var role = new UserRole { Id = Interlocked.Increment(ref _nextRoleId), Name = name, TenantId = TenantId, IsSystem = false };
        db.UserRoles.Add(role);
        await db.SaveChangesAsync();
        foreach (var key in keys)
        {
            db.RolePermissions.Add(new RolePermission { RoleId = role.Id, PermissionKey = key });
        }

        await db.SaveChangesAsync();
        return role.Id;
    }

    private static async Task<List<string>> Keys(WTFDbContext db, int roleId) =>
        await db.RolePermissions.IgnoreQueryFilters().Where(p => p.RoleId == roleId).Select(p => p.PermissionKey).OrderBy(k => k).ToListAsync();
}
