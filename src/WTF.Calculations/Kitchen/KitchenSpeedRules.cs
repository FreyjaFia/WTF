using WTF.Calculations.Sales;

namespace WTF.Calculations.Kitchen;

public sealed record KitchenTimes(DateTime CreatedAt, DateTime? StartedAt, DateTime? ReadyAt, DateTime? ServedAt);

public sealed record KitchenSpeedSummary(
    int OrderCount,
    double? AverageWaitMinutes,
    int WaitCount,
    double? AverageMakingMinutes,
    int MakingCount,
    double? AveragePickupMinutes,
    int PickupCount,
    double? AverageTotalMinutes,
    int TotalCount,
    int OverTargetCount,
    decimal OverTargetPercent);

public readonly record struct AverageWithCount(double? Average, int Count);

// How long an order spends at each kitchen step. Wait is order to Preparing, making is Preparing to Ready, pickup is Ready to
// Served and total is order to Ready. A step with a missing time is left out of its own average, never counted as zero.
public static class KitchenSpeedRules
{
    public const int DefaultTargetMinutes = 10;
    public const int MinTargetMinutes = 1;
    public const int MaxTargetMinutes = 120;

    public static bool IsValidTarget(int minutes) => minutes is >= MinTargetMinutes and <= MaxTargetMinutes;

    public static double? WaitMinutes(KitchenTimes t) => ReportRules.MinutesBetween(t.CreatedAt, t.StartedAt);

    public static double? MakingMinutes(KitchenTimes t) => ReportRules.MinutesBetween(t.StartedAt, t.ReadyAt);

    public static double? PickupMinutes(KitchenTimes t) => ReportRules.MinutesBetween(t.ReadyAt, t.ServedAt);

    public static double? TotalMinutes(KitchenTimes t) => ReportRules.MinutesBetween(t.CreatedAt, t.ReadyAt);

    public static bool IsOverTarget(double? totalMinutes, int targetMinutes) =>
        totalMinutes is { } total && total > targetMinutes;

    public static KitchenSpeedSummary Summarize(IEnumerable<KitchenTimes> orders, int targetMinutes)
    {
        var list = orders.ToList();
        var wait = list.Select(WaitMinutes).ToList();
        var making = list.Select(MakingMinutes).ToList();
        var pickup = list.Select(PickupMinutes).ToList();
        var total = list.Select(TotalMinutes).ToList();
        var totalCount = total.Count(m => m.HasValue);
        var over = total.Count(m => IsOverTarget(m, targetMinutes));

        return new KitchenSpeedSummary(
            list.Count,
            ReportRules.AverageMinutes(wait), wait.Count(m => m.HasValue),
            ReportRules.AverageMinutes(making), making.Count(m => m.HasValue),
            ReportRules.AverageMinutes(pickup), pickup.Count(m => m.HasValue),
            ReportRules.AverageMinutes(total), totalCount,
            over,
            OverTargetPercent(over, totalCount));
    }

    public static decimal OverTargetPercent(int overTargetCount, int knownCount) =>
        knownCount <= 0 ? 0m : Math.Round(overTargetCount * 100m / knownCount, 2, MidpointRounding.AwayFromZero);

    public static double? CombineAverages(IEnumerable<AverageWithCount> parts)
    {
        var known = parts.Where(p => p.Average.HasValue && p.Count > 0).ToList();
        var count = known.Sum(p => p.Count);
        return count == 0 ? null : known.Sum(p => p.Average!.Value * p.Count) / count;
    }
}
