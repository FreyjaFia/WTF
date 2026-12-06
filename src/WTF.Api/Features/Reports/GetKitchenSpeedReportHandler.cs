using MediatR;
using Microsoft.EntityFrameworkCore;
using System.Globalization;
using WTF.Api.Common.Time;
using WTF.Api.Features.Orders;
using WTF.Api.Features.Orders.Enums;
using WTF.Api.Features.Reports.DTOs;
using WTF.Calculations.Kitchen;
using WTF.Calculations.Orders;
using WTF.Calculations.Sales;
using WTF.Calculations.Time;
using WTF.Domain.Data;

namespace WTF.Api.Features.Reports;

public sealed record GetKitchenSpeedReportQuery : IRequest<List<KitchenSpeedReportRowDto>>
{
    public DateTime? FromDate { get; init; }
    public DateTime? ToDate { get; init; }
    public string? GroupBy { get; init; }
    public OrderSourceEnum? Source { get; init; }
}

public sealed class GetKitchenSpeedReportHandler(
    WTFDbContext db,
    IHttpContextAccessor httpContextAccessor) : IRequestHandler<GetKitchenSpeedReportQuery, List<KitchenSpeedReportRowDto>>
{
    public const string GroupByDay = "day";
    public const string GroupByHour = "hour";
    public const string GroupBySlowest = "slowest";
    public const int SlowestOrderLimit = 50;

    public static bool IsValidGroupBy(string? groupBy) =>
        string.IsNullOrWhiteSpace(groupBy)
        || groupBy.Trim().ToLowerInvariant() is GroupByDay or GroupByHour or GroupBySlowest;

    public async Task<List<KitchenSpeedReportRowDto>> Handle(GetKitchenSpeedReportQuery request, CancellationToken cancellationToken)
    {
        if (!IsValidGroupBy(request.GroupBy))
        {
            throw new InvalidOperationException("groupBy must be day, hour or slowest.");
        }

        var groupBy = string.IsNullOrWhiteSpace(request.GroupBy) ? GroupByDay : request.GroupBy.Trim().ToLowerInvariant();
        var timeZone = RequestTimeZone.ResolveFromRequest(httpContextAccessor);
        var (fromUtc, toExclusiveUtc) = ReportDateRange.ToUtcRange(request.FromDate ?? default, request.ToDate ?? default, timeZone);
        byte? source = request.Source.HasValue ? (byte)request.Source.Value : null;

        var targetMinutes = await db.TenantSettings
            .AsNoTracking()
            .Select(s => (int?)s.KitchenTargetMinutes)
            .FirstOrDefaultAsync(cancellationToken) ?? KitchenSpeedRules.DefaultTargetMinutes;

        // An order counts once the kitchen has marked it Ready. Cancelled orders and ones still waiting for approval are not kitchen work.
        var orders = await db.Orders
            .AsNoTracking()
            .Where(o =>
                o.CreatedAt >= fromUtc
                && o.CreatedAt < toExclusiveUtc
                && o.ReadyAt != null
                && o.StatusId != OrderStatuses.Cancelled
                && o.StatusId != OrderStatuses.PendingApproval
                && o.StatusId != OrderStatuses.PendingReview
                && (source == null || o.Source == source))
            .Select(o => new KitchenOrder(o.Id, o.OrderNumber, o.BranchId, o.CreatedAt, o.KitchenStartedAt, o.ReadyAt, o.KitchenServedAt))
            .ToListAsync(cancellationToken);

        if (groupBy == GroupBySlowest)
        {
            return await SlowestAsync(orders, targetMinutes, cancellationToken);
        }

        if (groupBy == GroupByHour)
        {
            return orders
                .GroupBy(o => ReportPeriods.LocalHour(o.CreatedAt, timeZone))
                .OrderBy(g => g.Key)
                .Select(g => ToRow(
                    g.Key.ToString("00", CultureInfo.InvariantCulture),
                    HourLabel(g.Key),
                    g.Select(o => o.Times),
                    targetMinutes))
                .ToList();
        }

        return orders
            .GroupBy(o => ReportPeriods.LocalDate(o.CreatedAt, timeZone))
            .OrderBy(g => g.Key)
            .Select(g => ToRow(
                g.Key.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture),
                g.Key.ToString("MMM dd, yyyy", CultureInfo.InvariantCulture),
                g.Select(o => o.Times),
                targetMinutes))
            .ToList();
    }

    private async Task<List<KitchenSpeedReportRowDto>> SlowestAsync(
        List<KitchenOrder> orders, int targetMinutes, CancellationToken cancellationToken)
    {
        var multiBranch = await OrderLabelLookup.IsMultiBranchAsync(db, cancellationToken);
        var branchCodes = multiBranch
            ? await db.Branches.AsNoTracking().ToDictionaryAsync(b => b.Id, b => b.Code, cancellationToken)
            : [];

        return orders
            .Select(o => (Order: o, Total: KitchenSpeedRules.TotalMinutes(o.Times)))
            .OrderByDescending(x => x.Total ?? 0d)
            .ThenBy(x => x.Order.OrderNumber)
            .Take(SlowestOrderLimit)
            .Select(x => ToRow(
                x.Order.Id.ToString(),
                OrderLabels.Number(x.Order.OrderNumber, branchCodes.GetValueOrDefault(x.Order.BranchId), multiBranch),
                [x.Order.Times],
                targetMinutes) with
            { OrderedAt = x.Order.CreatedAt })
            .ToList();
    }

    private static KitchenSpeedReportRowDto ToRow(string key, string label, IEnumerable<KitchenTimes> times, int targetMinutes)
    {
        var s = KitchenSpeedRules.Summarize(times, targetMinutes);
        return new KitchenSpeedReportRowDto(
            key, label, s.OrderCount,
            s.AverageWaitMinutes, s.WaitCount,
            s.AverageMakingMinutes, s.MakingCount,
            s.AveragePickupMinutes, s.PickupCount,
            s.AverageTotalMinutes, s.TotalCount,
            s.OverTargetCount, s.OverTargetPercent);
    }

    private static string HourLabel(int hour) =>
        new DateTime(2000, 1, 1, hour, 0, 0).ToString("h:00 tt", CultureInfo.InvariantCulture);

    private sealed record KitchenOrder(
        Guid Id, int OrderNumber, Guid BranchId, DateTime CreatedAt, DateTime? StartedAt, DateTime? ReadyAt, DateTime? ServedAt)
    {
        public KitchenTimes Times => new(CreatedAt, StartedAt, ReadyAt, ServedAt);
    }
}
