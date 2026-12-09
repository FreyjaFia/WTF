using Microsoft.EntityFrameworkCore;
using WTF.Api.Features.Refunds.DTOs;
using WTF.Calculations.Orders;
using WTF.Domain.Data;
using WTF.Domain.Entities;

namespace WTF.Api.Features.Refunds;

internal static class RefundReasonRules
{
    public const int MaxNameLength = 80;

    public static RefundReasonDto ToDto(RefundReason reason) =>
        new(reason.Id, reason.Name, reason.RequiresNote, reason.AppliesTo, reason.SortOrder, reason.IsActive, reason.IsSystem);

    public static byte ValidateAppliesTo(int appliesTo)
    {
        if (appliesTo is < RefundRules.AppliesToCancel or > RefundRules.AppliesToBoth)
        {
            throw new InvalidOperationException("Choose whether the reason is for cancels, refunds or both.");
        }

        return (byte)appliesTo;
    }

    public static async Task<string> ValidateNameAsync(
        WTFDbContext db,
        string? name,
        int? exceptId,
        CancellationToken cancellationToken)
    {
        var trimmed = name?.Trim();
        if (string.IsNullOrEmpty(trimmed))
        {
            throw new InvalidOperationException("Enter a name for the reason.");
        }

        if (trimmed.Length > MaxNameLength)
        {
            throw new InvalidOperationException($"The reason name can be at most {MaxNameLength} characters.");
        }

        var lower = trimmed.ToLower();
        var taken = await db.RefundReasons.AnyAsync(
            r => r.Name.ToLower() == lower && (exceptId == null || r.Id != exceptId),
            cancellationToken);
        if (taken)
        {
            throw new InvalidOperationException($"A reason named \"{trimmed}\" already exists.");
        }

        return trimmed;
    }
}
