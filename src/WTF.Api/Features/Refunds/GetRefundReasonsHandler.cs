using MediatR;
using Microsoft.EntityFrameworkCore;
using WTF.Api.Features.Refunds.DTOs;
using WTF.Calculations.Orders;
using WTF.Domain.Data;

namespace WTF.Api.Features.Refunds;

public record GetRefundReasonsQuery(bool IncludeInactive = false, int? AppliesTo = null) : IRequest<List<RefundReasonDto>>;

public class GetRefundReasonsHandler(WTFDbContext db) : IRequestHandler<GetRefundReasonsQuery, List<RefundReasonDto>>
{
    public async Task<List<RefundReasonDto>> Handle(GetRefundReasonsQuery request, CancellationToken cancellationToken)
    {
        var query = db.RefundReasons.AsNoTracking();
        if (!request.IncludeInactive)
        {
            query = query.Where(r => r.IsActive);
        }

        if (request.AppliesTo is RefundRules.AppliesToCancel or RefundRules.AppliesToRefund)
        {
            var flag = (byte)request.AppliesTo.Value;
            query = query.Where(r => (r.AppliesTo & flag) != 0);
        }

        return await query
            .OrderBy(r => r.SortOrder)
            .ThenBy(r => r.Name)
            .Select(r => new RefundReasonDto(r.Id, r.Name, r.RequiresNote, r.AppliesTo, r.SortOrder, r.IsActive, r.IsSystem))
            .ToListAsync(cancellationToken);
    }
}
