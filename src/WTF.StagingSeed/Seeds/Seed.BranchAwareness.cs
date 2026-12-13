using Microsoft.EntityFrameworkCore;
using WTF.Api.Features.Inventory;
using WTF.Api.Features.Inventory.Purchasing;
using WTF.Api.Features.Notifications;
using WTF.Calculations.Inventory;
using WTF.Domain.Data;
using WTF.Domain.Entities;

namespace WTF.StagingSeed;

internal static partial class Seed
{
    private static async Task SeedBranchAwarenessAsync()
    {
        await using var db = new SeedContext(options, shopId);

        if (await db.Items.AnyAsync(i => i.Name == "Cold Brew Keg"))
        {
            return;
        }

        var owner = await db.Users.IgnoreQueryFilters().FirstAsync(u => u.TenantId == shopId && u.Username == OwnerUsername);
        var manager = await db.Users.IgnoreQueryFilters().FirstOrDefaultAsync(u => u.TenantId == shopId && u.Username == "manager") ?? owner;
        var branches = await db.Branches.IgnoreQueryFilters().Where(b => b.TenantId == shopId).ToDictionaryAsync(b => b.Code);
        if (!branches.TryGetValue("BGC", out var bgc) || !branches.TryGetValue("QC", out var quezonCity))
        {
            return;
        }

        var main = branches.Values.First(b => b.IsMain);
        var beansSupplier = await EnsureSupplierAsync(db, shopId, owner.Id, "Bean Brothers Trading", "Rico Bean", "09175550101", 3);
        var dairySupplier = await EnsureSupplierAsync(db, shopId, owner.Id, "Metro Dairy Supply", "Lina Gatas", "09175550102", 1);
        await db.SaveChangesAsync();

        // Each item is carried at some branches only. An unticked branch keeps its row (quantity 0, not stocked).
        var rows = new (string Name, string Unit, decimal Cost, Supplier Supplier, string Pack, decimal PackUnits, decimal PackPrice, decimal Warning, decimal Critical, (Branch Branch, decimal Quantity)[] Stocked, Branch[] NotStocked)[]
        {
            ("Cold Brew Keg", "L", 420m, beansSupplier, "20 L keg", 20m, 8400m, 20m, 8m, [(main, 60m), (bgc, 18m)], [quezonCity]),
            ("Nitro Cartridges", "pcs", 85m, beansSupplier, "Box of 24", 24m, 2040m, 24m, 10m, [(main, 72m), (bgc, 40m), (quezonCity, 24m)], []),
            ("Ube Syrup", "bottle", 310m, dairySupplier, "Case of 6", 6m, 1860m, 6m, 3m, [(main, 12m), (quezonCity, 8m)], [bgc]),
        };

        var items = new Dictionary<string, Item>();
        foreach (var row in rows)
        {
            var item = new Item
            {
                Id = Guid.NewGuid(),
                TenantId = shopId,
                Name = row.Name,
                UnitName = row.Unit,
                CurrentQuantity = 0m,
                WarningQuantity = row.Warning,
                CriticalQuantity = row.Critical,
                CostPrice = row.Cost,
                AverageCost = row.Cost,
                YieldPercent = 100m,
                IsActive = true,
                CreatedAt = now.AddDays(-6),
                CreatedBy = owner.Id,
            };
            db.Items.Add(item);
            items[row.Name] = item;
            db.ItemSuppliers.Add(new ItemSupplier
            {
                Id = Guid.NewGuid(),
                TenantId = shopId,
                ItemId = item.Id,
                SupplierId = row.Supplier.Id,
                PackName = row.Pack,
                UnitsPerPack = row.PackUnits,
                PackPrice = row.PackPrice,
                IsPreferred = true,
                CreatedAt = now.AddDays(-6),
                CreatedBy = owner.Id,
            });
            foreach (var (branch, quantity) in row.Stocked)
            {
                Move(db, item, StockMovementTypes.AddStock, quantity, owner.Id, shopId, null, null, "Opening stock", row.Cost, branch.Id);
            }

            foreach (var branch in row.NotStocked)
            {
                db.ItemBranchStocks.Add(new ItemBranchStock { Id = Guid.NewGuid(), TenantId = shopId, ItemId = item.Id, BranchId = branch.Id, CurrentQuantity = 0m, IsStocked = false, UpdatedAt = now });
            }
        }

        await db.SaveChangesAsync();

        var nextPo = (await db.PurchaseOrders.IgnoreQueryFilters().Where(p => p.TenantId == shopId).MaxAsync(p => (int?)p.PoNumber) ?? 0) + 1;
        foreach (var (branch, supplier, status, itemName, packs, note) in new[]
                 {
                     (bgc, beansSupplier, PurchaseOrderStatuses.Sent, "Nitro Cartridges", 3m, "Nitro for the BGC weekend, deliver to the branch"),
                     (quezonCity, dairySupplier, PurchaseOrderStatuses.Draft, "Ube Syrup", 2m, "Ube syrup for the Quezon City promo, confirm the case price"),
                 })
        {
            var item = items[itemName];
            var row = rows.First(r => r.Name == itemName);
            var poId = Guid.NewGuid();
            db.PurchaseOrders.Add(new PurchaseOrder
            {
                Id = poId,
                TenantId = shopId,
                BranchId = branch.Id,
                PoNumber = nextPo++,
                SupplierId = supplier.Id,
                Status = status,
                ExpectedOn = DateOnly.FromDateTime(now.AddDays(2)),
                Note = note,
                CreatedAt = now.AddHours(-20),
                CreatedBy = manager.Id,
                SentAt = status == PurchaseOrderStatuses.Sent ? now.AddHours(-18) : null,
                SentBy = status == PurchaseOrderStatuses.Sent ? manager.Id : null,
            });
            db.PurchaseOrderLines.Add(new PurchaseOrderLine
            {
                Id = Guid.NewGuid(),
                TenantId = shopId,
                PurchaseOrderId = poId,
                ItemId = item.Id,
                PackName = row.Pack,
                UnitsPerPack = row.PackUnits,
                PackPrice = row.PackPrice,
                PacksOrdered = packs,
                PacksReceived = 0m,
            });
        }

        var milk = await db.Items.FirstAsync(i => i.Name == "Fresh Milk");
        var transfers = new (Branch From, Branch To, Item Item, decimal Quantity, string Note, int HoursAgo)[]
        {
            (bgc, quezonCity, milk, 500m, "Milk for the Quezon City morning rush", 30),
            (main, quezonCity, items["Ube Syrup"], 4m, "Ube syrup for the Quezon City promo", 5),
        };
        var transferIds = new List<Guid>();
        foreach (var (from, to, item, quantity, note, hoursAgo) in transfers)
        {
            var transfer = new StockTransfer { Id = Guid.NewGuid(), TenantId = shopId, FromBranchId = from.Id, ToBranchId = to.Id, Notes = note, CreatedAt = now.AddHours(-hoursAgo), CreatedBy = owner.Id };
            db.StockTransfers.Add(transfer);
            db.StockTransferLines.Add(new StockTransferLine { Id = Guid.NewGuid(), TenantId = shopId, TransferId = transfer.Id, ItemId = item.Id, Quantity = quantity, UnitCost = item.CostPrice });
            Move(db, item, StockMovementTypes.TransferOut, -quantity, owner.Id, shopId, StockMovementTypes.StockTransferReference, transfer.Id, $"Transfer to {to.Name}", item.CostPrice, from.Id);
            Move(db, item, StockMovementTypes.TransferIn, quantity, owner.Id, shopId, StockMovementTypes.StockTransferReference, transfer.Id, $"Transfer from {from.Name}", item.CostPrice, to.Id);
            transferIds.Add(transfer.Id);
        }

        await db.SaveChangesAsync();

        // Bell rows about other branches, stamped newest so they sit at the top of the bell
        var people = new List<Guid> { owner.Id, manager.Id };
        var stockManager = await db.Users.IgnoreQueryFilters().Where(u => u.TenantId == shopId && u.Username == "stockmgr").Select(u => (Guid?)u.Id).FirstOrDefaultAsync();
        if (stockManager is not null)
        {
            people.Add(stockManager.Value);
        }

        var keg = items["Cold Brew Keg"];
        var bell = new List<Notification>();
        foreach (var personId in people.Distinct())
        {
            bell.Add(new Notification
            {
                UserId = personId,
                Kind = NotificationKinds.StockTransferred,
                Severity = 0,
                Title = TransferAlertRules.ArrivedTitle(quezonCity.Name),
                Body = TransferAlertRules.ArrivedBody(main.Name, [new TransferAlertLine("Ube Syrup", 4m, "bottle")]),
                Path = $"/inventory/transfers?focus={transferIds[1]}",
                SubjectId = transferIds[1],
                BranchId = quezonCity.Id,
                CreatedAt = now.AddMinutes(-4),
            });
            bell.Add(new Notification
            {
                UserId = personId,
                Kind = "StockAlert",
                Severity = 1,
                Title = $"Low stock: {keg.Name}",
                Body = $"18 {keg.UnitName} left at {bgc.Name}. The warning level is 20 {keg.UnitName}.",
                Path = $"/inventory/items/details/{keg.Id}",
                SubjectId = keg.Id,
                BranchId = bgc.Id,
                CreatedAt = now.AddMinutes(-6),
            });
            bell.Add(new Notification
            {
                UserId = personId,
                Kind = NotificationKinds.WasteReview,
                Severity = 1,
                Title = "Waste to review: Fresh Milk",
                Body = $"600 ml recorded as Spoiled at {quezonCity.Name}, above the 500 ml limit.",
                Path = "/inventory/waste?status=PendingReview",
                SubjectId = Guid.NewGuid(),
                BranchId = quezonCity.Id,
                CreatedAt = now.AddMinutes(-9),
            });
        }

        db.Notifications.AddRange(bell);
        await db.SaveChangesAsync();
        added.Add("branch stock: Cold Brew Keg, Nitro Cartridges and Ube Syrup carried at some branches, 2 branch purchase orders, 2 transfers and bell rows for other branches");
    }
}
