using Microsoft.EntityFrameworkCore;
using WTF.Domain.Data;
using WTF.Domain.Entities;

namespace WTF.Api.Features.Inventory;

// "Stocked at": a branch that does not carry an item does not track it. The row stays (history, movements and reports keep
// working), the branch just stops counting it: no alerts, no reorder, no pickers. A missing row counts as stocked, so old
// data and old app versions behave as before.
internal static class StockedAt
{
    public static IQueryable<ItemBranchStock> Where(IQueryable<ItemBranchStock> rows) => rows.Where(s => s.IsStocked);

    public static async Task<HashSet<Guid>> NotStockedItemIdsAsync(
        WTFDbContext db, Guid branchId, IEnumerable<Guid> itemIds, CancellationToken cancellationToken)
    {
        var ids = itemIds.Distinct().ToList();
        if (ids.Count == 0)
        {
            return [];
        }

        var notStocked = await db.ItemBranchStocks
            .IgnoreQueryFilters([WTFDbContext.BranchFilterName])
            .AsNoTracking()
            .Where(s => s.BranchId == branchId && !s.IsStocked && ids.Contains(s.ItemId))
            .Select(s => s.ItemId)
            .ToListAsync(cancellationToken);

        return [.. notStocked];
    }

    public static async Task<bool> IsStockedAsync(WTFDbContext db, Guid itemId, Guid branchId, CancellationToken cancellationToken) =>
        !await db.ItemBranchStocks
            .IgnoreQueryFilters([WTFDbContext.BranchFilterName])
            .AsNoTracking()
            .AnyAsync(s => s.ItemId == itemId && s.BranchId == branchId && !s.IsStocked, cancellationToken);
}
