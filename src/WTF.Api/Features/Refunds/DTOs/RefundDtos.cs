namespace WTF.Api.Features.Refunds.DTOs;

public record RefundReasonDto(int Id, string Name, bool RequiresNote, int AppliesTo, int SortOrder, bool IsActive, bool IsSystem);

public record OrderRefundDto(
    Guid Id,
    int Kind,
    int? ReasonId,
    string ReasonName,
    string? Note,
    decimal? Amount,
    decimal? TipsAmount,
    string? PaymentMethod,
    int LinesNotReturned,
    string RequestedByName,
    string? ApprovedByName,
    DateTime RequestedAt,
    DateTime? ApprovedAt,
    int ApprovalMode);
