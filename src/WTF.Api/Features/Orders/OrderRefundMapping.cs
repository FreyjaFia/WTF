using Microsoft.EntityFrameworkCore;
using WTF.Api.Features.Orders.Enums;
using WTF.Api.Features.Refunds.DTOs;
using WTF.Domain.Data;
using WTF.Domain.Entities;

namespace WTF.Api.Features.Orders;

internal static class OrderRefundMapping
{
    // The order itself was already found for this person (a bell row can name an order of another branch they may use), so the
    // branch filter is not applied again to its record.
    public static async Task<OrderRefundDto?> LoadAsync(WTFDbContext db, Guid orderId, CancellationToken cancellationToken)
    {
        var refund = await db.OrderRefunds
            .AsNoTracking()
            .IgnoreQueryFilters([WTFDbContext.BranchFilterName])
            .FirstOrDefaultAsync(r => r.OrderId == orderId, cancellationToken);
        if (refund is null)
        {
            return null;
        }

        var peopleIds = new[] { refund.RequestedBy, refund.ApprovedBy ?? refund.RequestedBy };
        var names = await db.Users
            .AsNoTracking()
            .Where(u => peopleIds.Contains(u.Id))
            .Select(u => new { u.Id, u.FirstName, u.LastName })
            .ToDictionaryAsync(u => u.Id, u => $"{u.FirstName} {u.LastName}".Trim(), cancellationToken);

        return ToDto(
            refund,
            names.GetValueOrDefault(refund.RequestedBy, string.Empty),
            refund.ApprovedBy is { } approver ? names.GetValueOrDefault(approver) : null);
    }

    public static OrderRefundDto ToDto(OrderRefund refund, string requestedByName, string? approvedByName) =>
        new(
            refund.Id,
            refund.Kind,
            refund.ReasonId,
            refund.ReasonName,
            refund.Note,
            refund.Amount,
            refund.TipsAmount,
            refund.PaymentMethodId.HasValue ? ((PaymentMethodEnum)refund.PaymentMethodId.Value).ToString() : null,
            refund.LinesNotReturned,
            requestedByName,
            approvedByName,
            refund.RequestedAt,
            refund.ApprovedAt,
            refund.ApprovalMode);
}
