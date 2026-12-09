using MediatR;
using Microsoft.EntityFrameworkCore;
using WTF.Api.Common.Extensions;
using WTF.Api.Features.Audit.Enums;
using WTF.Api.Features.Refunds.DTOs;
using WTF.Api.Services;
using WTF.Domain.Data;

namespace WTF.Api.Features.Refunds;

public record UpdateRefundReasonCommand(int Id, string? Name, bool RequiresNote, int AppliesTo, int SortOrder) : IRequest<RefundReasonDto?>;

public class UpdateRefundReasonHandler(
    WTFDbContext db,
    IHttpContextAccessor httpContextAccessor,
    IAuditService auditService) : IRequestHandler<UpdateRefundReasonCommand, RefundReasonDto?>
{
    public async Task<RefundReasonDto?> Handle(UpdateRefundReasonCommand request, CancellationToken cancellationToken)
    {
        var reason = await db.RefundReasons.FirstOrDefaultAsync(r => r.Id == request.Id, cancellationToken);
        if (reason is null)
        {
            return null;
        }

        if (reason.IsSystem && reason.RequiresNote && !request.RequiresNote)
        {
            throw new InvalidOperationException($"\"{reason.Name}\" is a built-in reason and always needs a note.");
        }

        var name = await RefundReasonRules.ValidateNameAsync(db, request.Name, reason.Id, cancellationToken);
        var appliesTo = RefundReasonRules.ValidateAppliesTo(request.AppliesTo);
        var oldValues = new { reason.Name, reason.RequiresNote, reason.AppliesTo, reason.SortOrder };
        var userId = httpContextAccessor.HttpContext!.User.GetUserId();

        reason.Name = name;
        reason.RequiresNote = request.RequiresNote;
        reason.AppliesTo = appliesTo;
        reason.SortOrder = request.SortOrder;
        reason.UpdatedAt = DateTime.UtcNow;
        reason.UpdatedBy = userId;
        await db.SaveChangesAsync(cancellationToken);

        await auditService.LogAsync(
            AuditAction.RefundReasonUpdated,
            AuditEntityType.RefundReason,
            reason.Id.ToString(),
            oldValues: oldValues,
            newValues: new { reason.Name, reason.RequiresNote, reason.AppliesTo, reason.SortOrder },
            userId: userId,
            cancellationToken: cancellationToken);

        return RefundReasonRules.ToDto(reason);
    }
}
