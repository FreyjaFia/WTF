using MediatR;
using Microsoft.EntityFrameworkCore;
using WTF.Api.Common.Auth.Permissions;
using WTF.Api.Common.DTOs;
using WTF.Api.Common.Extensions;
using WTF.Api.Features.Orders.DTOs;
using WTF.Calculations.Orders;
using WTF.Domain.Data;
using WTF.Domain.Entities;

namespace WTF.Api.Features.Orders;

public sealed record GetVoidRequestsQuery(
    int? Status = null,
    Guid? BranchId = null,
    int Page = 1,
    int PageSize = 20,
    string? Sort = null,
    string? Dir = null) : IRequest<PagedResultDto<VoidRequestDto>>;

public sealed record GetVoidRequestByIdQuery(Guid Id) : IRequest<VoidRequestDto?>;

public sealed record GetVoidRequestCountQuery : IRequest<VoidRequestCountDto>;

public sealed record VoidRequestCountDto(int Count);

internal static class VoidRequestAccess
{
    // Approvers see every request of the branches they may use; anyone else sees only their own.
    public static IQueryable<VoidRequest> VisibleTo(IQueryable<VoidRequest> query, System.Security.Claims.ClaimsPrincipal user)
    {
        if (PermissionChecks.Has(user, PermissionKeys.OrdersVoidApprove))
        {
            return query;
        }

        var userId = user.GetUserId();
        return query.Where(r => r.RequestedBy == userId);
    }
}

public sealed class GetVoidRequestsHandler(WTFDbContext db, IHttpContextAccessor httpContextAccessor, TimeProvider clock)
    : IRequestHandler<GetVoidRequestsQuery, PagedResultDto<VoidRequestDto>>
{
    private const int MaxPageSize = 100;

    public async Task<PagedResultDto<VoidRequestDto>> Handle(GetVoidRequestsQuery request, CancellationToken cancellationToken)
    {
        var user = httpContextAccessor.HttpContext!.User;
        await VoidRequestMapping.ExpireOverdueAsync(db, clock.GetUtcNow().UtcDateTime, cancellationToken);

        var page = Math.Max(1, request.Page);
        var pageSize = Math.Clamp(request.PageSize, 1, MaxPageSize);

        // The list follows the branch switcher: the usual branch filter applies.
        var query = VoidRequestAccess.VisibleTo(db.VoidRequests.AsNoTracking(), user);
        if (request.BranchId is { } branchId)
        {
            query = query.Where(r => r.BranchId == branchId);
        }

        var facets = await query
            .GroupBy(r => r.Status)
            .Select(g => new { Status = (int)g.Key, Count = g.Count() })
            .ToDictionaryAsync(g => g.Status.ToString(System.Globalization.CultureInfo.InvariantCulture), g => g.Count, cancellationToken);

        if (request.Status is { } status)
        {
            query = query.Where(r => r.Status == status);
        }

        var total = await query.CountAsync(cancellationToken);
        var descending = !string.Equals(request.Dir, "asc", StringComparison.OrdinalIgnoreCase);
        var ordered = Sort(query, request.Sort, descending);

        var rows = await ordered
            .Skip((page - 1) * pageSize)
            .Take(pageSize)
            .ToListAsync(cancellationToken);

        return new PagedResultDto<VoidRequestDto>(
            await VoidRequestMapping.ToDtosAsync(db, rows, false, cancellationToken), page, pageSize, total, facets);
    }

    private static IOrderedQueryable<VoidRequest> Sort(IQueryable<VoidRequest> query, string? sort, bool descending) =>
        (sort?.ToLowerInvariant()) switch
        {
            "order" => descending
                ? query.OrderByDescending(r => r.Order.OrderNumber).ThenByDescending(r => r.RequestedAt)
                : query.OrderBy(r => r.Order.OrderNumber).ThenBy(r => r.RequestedAt),
            "branch" => descending
                ? query.OrderByDescending(r => r.Branch.Name).ThenByDescending(r => r.RequestedAt)
                : query.OrderBy(r => r.Branch.Name).ThenBy(r => r.RequestedAt),
            "requestedby" => descending
                ? query.OrderByDescending(r => r.RequestedByNavigation.FirstName).ThenByDescending(r => r.RequestedAt)
                : query.OrderBy(r => r.RequestedByNavigation.FirstName).ThenBy(r => r.RequestedAt),
            "reason" => descending
                ? query.OrderByDescending(r => r.ReasonName).ThenByDescending(r => r.RequestedAt)
                : query.OrderBy(r => r.ReasonName).ThenBy(r => r.RequestedAt),
            "amount" => descending
                ? query.OrderByDescending(r => r.OrderTotal).ThenByDescending(r => r.RequestedAt)
                : query.OrderBy(r => r.OrderTotal).ThenBy(r => r.RequestedAt),
            _ => descending
                ? query.OrderByDescending(r => r.RequestedAt)
                : query.OrderBy(r => r.RequestedAt)
        };
}

public sealed class GetVoidRequestByIdHandler(WTFDbContext db, IHttpContextAccessor httpContextAccessor, TimeProvider clock)
    : IRequestHandler<GetVoidRequestByIdQuery, VoidRequestDto?>
{
    public async Task<VoidRequestDto?> Handle(GetVoidRequestByIdQuery request, CancellationToken cancellationToken)
    {
        await VoidRequestMapping.ExpireOverdueAsync(db, clock.GetUtcNow().UtcDateTime, cancellationToken);

        var row = await VoidRequestAccess
            .VisibleTo(VoidRequestMapping.InAllowedBranches(db).AsNoTracking(), httpContextAccessor.HttpContext!.User)
            .FirstOrDefaultAsync(r => r.Id == request.Id, cancellationToken);

        return row is null ? null : (await VoidRequestMapping.ToDtosAsync(db, [row], true, cancellationToken))[0];
    }
}

public sealed class GetVoidRequestCountHandler(WTFDbContext db, IHttpContextAccessor httpContextAccessor, TimeProvider clock)
    : IRequestHandler<GetVoidRequestCountQuery, VoidRequestCountDto>
{
    public async Task<VoidRequestCountDto> Handle(GetVoidRequestCountQuery request, CancellationToken cancellationToken)
    {
        var now = clock.GetUtcNow().UtcDateTime;
        await VoidRequestMapping.ExpireOverdueAsync(db, now, cancellationToken);

        var count = await VoidRequestAccess
            .VisibleTo(db.VoidRequests.AsNoTracking(), httpContextAccessor.HttpContext!.User)
            .CountAsync(r => r.Status == VoidApprovalRules.StatusOpen, cancellationToken);
        return new VoidRequestCountDto(count);
    }
}
