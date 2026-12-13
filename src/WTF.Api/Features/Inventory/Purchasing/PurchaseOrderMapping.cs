using Microsoft.EntityFrameworkCore;
using WTF.Api.Common.Tenancy;
using WTF.Calculations.Inventory;
using WTF.Domain.Data;
using WTF.Domain.Entities;

namespace WTF.Api.Features.Inventory.Purchasing;

internal static class PurchaseOrderMapping
{
    public static PurchaseOrderLineDto ToLineDto(PurchaseOrderLine line) =>
        new(line.ItemId, line.Item.Name, line.Item.UnitName, line.PackName, line.UnitsPerPack, line.PackPrice,
            line.PacksOrdered, line.PacksReceived, PurchasingRules.LineTotal(line.PacksOrdered, line.PackPrice));

    public static PurchaseOrderSummaryDto ToSummary(
        PurchaseOrder order, IReadOnlyCollection<PurchaseOrderLine> lines, IReadOnlyDictionary<Guid, (string Code, string Name)> branches)
    {
        var totals = lines.Select(l => PurchasingRules.LineTotal(l.PacksOrdered, l.PackPrice)).ToList();
        decimal? total = totals.Count == 0 || totals.Any(t => t is null) ? null : totals.Sum(t => t!.Value);
        return new PurchaseOrderSummaryDto(
            order.Id, order.PoNumber, order.SupplierId, order.Supplier.Name, order.Status, order.ExpectedOn, order.Note,
            order.CreatedAt, order.CreatedByNavigation.Username, order.SentAt, lines.Count, total,
            order.BranchId, branches.GetValueOrDefault(order.BranchId).Code, branches.GetValueOrDefault(order.BranchId).Name);
    }

    // The shop's own branches, not only the ones the person is working in: a list under "All branches" and a link to an order of another allowed
    // branch both name where the order belongs.
    public static async Task<Dictionary<Guid, (string Code, string Name)>> BranchesAsync(WTFDbContext db, CancellationToken cancellationToken) =>
        await db.Branches
            .IgnoreQueryFilters([WTFDbContext.BranchFilterName])
            .AsNoTracking()
            .ToDictionaryAsync(b => b.Id, b => (b.Code, b.Name), cancellationToken);

    // Finds an order of any branch the person may use (not only the one they work in), so a link or a bell row opens it. An order of
    // a branch they may not use answers exactly like one that does not exist.
    public static async Task<PurchaseOrderDto?> LoadAsync(WTFDbContext db, Guid id, CancellationToken cancellationToken)
    {
        var order = await AllowedBranchLookup.PurchaseOrders(db)
            .AsNoTracking()
            .Include(o => o.Supplier)
            .Include(o => o.CreatedByNavigation)
            .Include(o => o.PurchaseOrderLines).ThenInclude(l => l.Item)
            .FirstOrDefaultAsync(o => o.Id == id, cancellationToken);
        if (order is null)
        {
            return null;
        }

        var receiptIds = await db.StockReceipts
            .AsNoTracking()
            .IgnoreQueryFilters([WTFDbContext.BranchFilterName])
            .Where(r => r.PurchaseOrderId == id)
            .OrderBy(r => r.CreatedAt)
            .Select(r => r.Id)
            .ToListAsync(cancellationToken);

        var lines = order.PurchaseOrderLines.OrderBy(l => l.Item.Name).ToList();
        var branches = await BranchesAsync(db, cancellationToken);
        return new PurchaseOrderDto(ToSummary(order, lines, branches), [.. lines.Select(ToLineDto)], receiptIds);
    }
}
