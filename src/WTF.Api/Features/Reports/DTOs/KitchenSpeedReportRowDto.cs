namespace WTF.Api.Features.Reports.DTOs;

public sealed record KitchenSpeedReportRowDto(
    string GroupKey,
    string Label,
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
    decimal OverTargetPercent,
    DateTime? OrderedAt = null);
