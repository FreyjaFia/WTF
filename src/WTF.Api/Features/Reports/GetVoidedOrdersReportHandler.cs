using MediatR;
using Microsoft.EntityFrameworkCore;
using WTF.Api.Common.Orders;
using WTF.Api.Common.Time;
using WTF.Api.Features.OrderLinks;
using WTF.Api.Features.Orders.Enums;
using WTF.Api.Features.Reports.DTOs;
using WTF.Calculations.Orders;
using WTF.Calculations.Sales;
using WTF.Calculations.Time;
using WTF.Domain.Data;
using WTF.Domain.Entities;

namespace WTF.Api.Features.Reports;

public sealed record GetVoidedOrdersReportQuery : IRequest<List<VoidedOrderReportRowDto>>
{
    public DateTime? FromDate { get; init; }
    public DateTime? ToDate { get; init; }
    public OrderSourceEnum? Source { get; init; }
    public int? ReasonId { get; init; }
}

public sealed record GetVoidReasonSummaryQuery : IRequest<List<VoidReasonSummaryDto>>
{
    public DateTime? FromDate { get; init; }
    public DateTime? ToDate { get; init; }
    public OrderSourceEnum? Source { get; init; }
    public int? ReasonId { get; init; }
}

public sealed class GetVoidReasonSummaryHandler(ISender sender) : IRequestHandler<GetVoidReasonSummaryQuery, List<VoidReasonSummaryDto>>
{
    public async Task<List<VoidReasonSummaryDto>> Handle(GetVoidReasonSummaryQuery request, CancellationToken cancellationToken)
    {
        var rows = await sender.Send(
            new GetVoidedOrdersReportQuery
            {
                FromDate = request.FromDate,
                ToDate = request.ToDate,
                Source = request.Source,
                ReasonId = request.ReasonId
            },
            cancellationToken);

        return [.. RefundReportRules
            .TotalsByReason(rows.Select(r => (r.ReasonName ?? VoidedOrderKinds.NotRecorded, r.Amount)))
            .Select(t => new VoidReasonSummaryDto(t.ReasonName, t.Count, t.Amount))];
    }
}

public sealed class GetVoidedOrdersReportHandler(
    WTFDbContext db,
    IHttpContextAccessor httpContextAccessor) : IRequestHandler<GetVoidedOrdersReportQuery, List<VoidedOrderReportRowDto>>
{
    public async Task<List<VoidedOrderReportRowDto>> Handle(GetVoidedOrdersReportQuery request, CancellationToken cancellationToken)
    {
        var timeZone = RequestTimeZone.ResolveFromRequest(httpContextAccessor);
        var (fromUtc, toExclusiveUtc) = ReportDateRange.ToUtcRange(request.FromDate ?? default, request.ToDate ?? default, timeZone);
        byte? source = request.Source.HasValue ? (byte)request.Source.Value : null;
        var reasonId = request.ReasonId;

        var finished = db.Orders
            .AsNoTracking()
            .Where(o =>
                o.CreatedAt >= fromUtc
                && o.CreatedAt < toExclusiveUtc
                && (o.StatusId == OrderStatuses.Completed || o.StatusId == OrderStatuses.Cancelled || o.StatusId == OrderStatuses.Refunded)
                && (source == null || o.Source == source));

        var allVoided = finished.Where(o => o.StatusId == OrderStatuses.Cancelled || o.StatusId == OrderStatuses.Refunded);

        var voided = await allVoided
            .Where(o => reasonId == null || db.OrderRefunds.Any(r => r.OrderId == o.Id && r.ReasonId == reasonId))
            .Include(o => o.CreatedByNavigation)
            .Include(o => o.UpdatedByNavigation)
            .Include(o => o.OrderItems)
                .ThenInclude(oi => oi.Product)
            .Include(o => o.OrderBundlePromotions)
            .ToReportListAsync(cancellationToken);

        var finishedPerStaff = await finished
            .GroupBy(o => o.CreatedBy)
            .Select(g => new { StaffId = g.Key, Total = g.Count() })
            .ToDictionaryAsync(x => x.StaffId, x => x.Total, cancellationToken);

        var voidedPerStaff = await allVoided
            .GroupBy(o => o.CreatedBy)
            .Select(g => new { StaffId = g.Key, Total = g.Count() })
            .ToDictionaryAsync(x => x.StaffId, x => x.Total, cancellationToken);

        var voidedIds = voided.Select(o => o.Id).ToList();
        var refunds = await db.OrderRefunds
            .AsNoTracking()
            .Include(r => r.ApprovedByNavigation)
            .Where(r => voidedIds.Contains(r.OrderId))
            .ToDictionaryAsync(r => r.OrderId, cancellationToken);

        var overridePrices = await AddOnPriceLookup.ForOrdersAsync(db, voided, cancellationToken);

        return voided
            .OrderByDescending(o => o.UpdatedAt ?? o.CreatedAt)
            .Select(o =>
            {
                var refund = refunds.GetValueOrDefault(o.Id);
                return new VoidedOrderReportRowDto(
                    o.Id,
                    o.OrderNumber,
                    ReportPeriods.LocalDateTime(o.CreatedAt, timeZone),
                    o.UpdatedAt.HasValue ? ReportPeriods.LocalDateTime(o.UpdatedAt.Value, timeZone) : null,
                    VoidedOrderKinds.For(o),
                    StaffName(o),
                    VoidedOrderKinds.VoidedByName(o),
                    OrderMetrics.ComputeOrderTotal(o, overridePrices),
                    VoidedOrderKinds.ReasonFor(o, refund),
                    SalesRules.VoidRate(voidedPerStaff.GetValueOrDefault(o.CreatedBy), finishedPerStaff.GetValueOrDefault(o.CreatedBy)),
                    refund?.ReasonId,
                    VoidedOrderKinds.ReasonNameFor(o, refund),
                    refund?.ApprovedByNavigation is { } approver ? $"{approver.FirstName} {approver.LastName}".Trim() : null);
            })
            .ToList();
    }

    private static string StaffName(Order order) =>
        (order.CreatedByNavigation.Username == SubmitPublicOrderHandler.SystemUsername || order.CreatedByNavigation.Username.StartsWith(SubmitPublicOrderHandler.SystemUsernamePrefix))
            ? GetStaffPerformanceReportHandler.CustomerLinkLabel
            : $"{order.CreatedByNavigation.FirstName} {order.CreatedByNavigation.LastName}".Trim();
}
