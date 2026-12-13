using Microsoft.EntityFrameworkCore;
using WTF.Domain.Data;
using WTF.Domain.Entities;

namespace WTF.Api.Common.Tenancy;

// Finds one record by id in any branch the person may use, not only the one they are working in, so a link or a bell row about
// another of their branches opens (the page then switches to that branch). A record of a branch they may not use is simply not
// in the result: it answers exactly like one that does not exist, so nothing about other branches leaks.
public static class AllowedBranchLookup
{
    public static IQueryable<PurchaseOrder> PurchaseOrders(WTFDbContext db)
    {
        var filterByBranch = db.BranchFilterEnabled;
        var allowed = db.AllowedBranchIds.ToList();
        return db.PurchaseOrders
            .IgnoreQueryFilters([WTFDbContext.BranchFilterName])
            .Where(o => !filterByBranch || allowed.Contains(o.BranchId));
    }

    public static IQueryable<StockTransfer> Transfers(WTFDbContext db)
    {
        var filterByBranch = db.BranchFilterEnabled;
        var allowed = db.AllowedBranchIds.ToList();
        return db.StockTransfers
            .IgnoreQueryFilters([WTFDbContext.BranchFilterName])
            .Where(t => !filterByBranch || allowed.Contains(t.FromBranchId) || allowed.Contains(t.ToBranchId));
    }
}
