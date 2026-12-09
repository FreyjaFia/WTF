using Microsoft.EntityFrameworkCore;
using System.Text.Json;
using WTF.Api.Common.Orders;
using WTF.Api.Features.Orders.DTOs;
using WTF.Calculations.Orders;
using WTF.Domain.Data;
using WTF.Domain.Entities;

namespace WTF.Api.Features.Orders;

internal static class VoidRequestMapping
{
    // A request can be opened from a bell row of another branch the person may use, so the branch filter is replaced by the
    // person's allowed branches.
    public static IQueryable<VoidRequest> InAllowedBranches(WTFDbContext db)
    {
        var filterByBranch = db.BranchFilterEnabled;
        var allowedBranchIds = db.AllowedBranchIds.ToList();
        return db.VoidRequests
            .IgnoreQueryFilters([WTFDbContext.BranchFilterName])
            .Where(r => !filterByBranch || allowedBranchIds.Contains(r.BranchId));
    }

    public static async Task ExpireOverdueAsync(WTFDbContext db, DateTime now, CancellationToken cancellationToken)
    {
        // Written lazily when somebody looks: no background job is needed for a request nobody answered.
        await db.VoidRequests
            .IgnoreQueryFilters([WTFDbContext.BranchFilterName])
            .Where(r => r.Status == VoidApprovalRules.StatusOpen && r.ExpiresAt <= now)
            .ExecuteUpdateAsync(setters => setters
                .SetProperty(r => r.Status, VoidApprovalRules.StatusExpired)
                .SetProperty(r => r.DecidedAt, now), cancellationToken);
    }

    public static async Task<VoidRequestDto?> LoadOpenForOrderAsync(
        WTFDbContext db, Guid orderId, DateTime now, CancellationToken cancellationToken)
    {
        var request = await InAllowedBranches(db)
            .AsNoTracking()
            .FirstOrDefaultAsync(r => r.OrderId == orderId && r.Status == VoidApprovalRules.StatusOpen && r.ExpiresAt > now, cancellationToken);
        return request is null ? null : (await ToDtosAsync(db, [request], false, cancellationToken))[0];
    }

    public static async Task<List<VoidRequestDto>> ToDtosAsync(
        WTFDbContext db, IReadOnlyList<VoidRequest> requests, bool withLines, CancellationToken cancellationToken)
    {
        if (requests.Count == 0)
        {
            return [];
        }

        var personIds = requests.Select(r => r.RequestedBy)
            .Concat(requests.Where(r => r.DecidedBy.HasValue).Select(r => r.DecidedBy!.Value))
            .Distinct()
            .ToList();
        var names = await db.Users
            .AsNoTracking()
            .Where(u => personIds.Contains(u.Id))
            .Select(u => new { u.Id, u.FirstName, u.LastName })
            .ToDictionaryAsync(u => u.Id, u => $"{u.FirstName} {u.LastName}".Trim(), cancellationToken);

        var orderIds = requests.Select(r => r.OrderId).Distinct().ToList();
        var orders = await db.Orders
            .AsNoTracking()
            .IgnoreQueryFilters([WTFDbContext.BranchFilterName])
            .Where(o => orderIds.Contains(o.Id))
            .Select(o => new { o.Id, o.OrderNumber })
            .ToDictionaryAsync(o => o.Id, o => o.OrderNumber, cancellationToken);

        var branchIds = requests.Select(r => r.BranchId).Distinct().ToList();
        var branches = await db.Branches
            .AsNoTracking()
            .IgnoreQueryFilters([WTFDbContext.BranchFilterName])
            .Where(b => branchIds.Contains(b.Id))
            .Select(b => new { b.Id, b.Name, b.Code })
            .ToDictionaryAsync(b => b.Id, cancellationToken);
        var multiBranch = await OrderLabelLookup.IsMultiBranchAsync(db, cancellationToken);

        var dtos = new List<VoidRequestDto>(requests.Count);
        foreach (var request in requests)
        {
            var number = orders.GetValueOrDefault(request.OrderId);
            branches.TryGetValue(request.BranchId, out var branch);
            dtos.Add(new VoidRequestDto(
                request.Id,
                request.OrderId,
                number,
                OrderLabels.Number(number, branch?.Code, multiBranch),
                request.BranchId,
                branch?.Name ?? string.Empty,
                request.Kind,
                request.ReasonId,
                request.ReasonName,
                request.Note,
                LineIds(request),
                request.OrderTotal,
                request.Status,
                request.RequestedBy,
                names.GetValueOrDefault(request.RequestedBy, string.Empty),
                request.RequestedAt,
                request.DecidedBy,
                request.DecidedBy is { } decider ? names.GetValueOrDefault(decider) : null,
                request.DecidedAt,
                request.DecisionNote,
                request.ExpiresAt,
                withLines ? await LinesAsync(db, request.OrderId, cancellationToken) : null));
        }

        return dtos;
    }

    public static List<Guid> LineIds(VoidRequest request) =>
        string.IsNullOrWhiteSpace(request.NotReturnedLineIds)
            ? []
            : JsonSerializer.Deserialize<List<Guid>>(request.NotReturnedLineIds) ?? [];

    public static string? SerializeLineIds(IReadOnlyCollection<Guid> lineIds) =>
        lineIds.Count == 0 ? null : JsonSerializer.Serialize(lineIds);

    private static async Task<List<OrderItemDto>> LinesAsync(WTFDbContext db, Guid orderId, CancellationToken cancellationToken)
    {
        var parents = await db.OrderItems
            .AsNoTracking()
            .IgnoreQueryFilters([WTFDbContext.BranchFilterName])
            .Where(oi => oi.OrderId == orderId && oi.ParentOrderItemId == null)
            .Include(oi => oi.Product)
            .Include(oi => oi.InverseParentOrderItem)
                .ThenInclude(child => child.Product)
            .AsSplitQuery()
            .ToListAsync(cancellationToken);
        var overridePrices = await AddOnPriceLookup.ForParentItemsAsync(db, parents, cancellationToken);
        return OrderMapping.ToItemDtos(parents, overridePrices);
    }
}
