using MediatR;
using WTF.Api.Common.Extensions;
using WTF.Api.Features.Audit.Enums;
using WTF.Api.Features.Refunds.DTOs;
using WTF.Api.Services;
using WTF.Domain.Data;
using WTF.Domain.Entities;

namespace WTF.Api.Features.Refunds;

public record RefundReasonRequest(string? Name, bool RequiresNote, int AppliesTo, int SortOrder);

public record CreateRefundReasonCommand(string? Name, bool RequiresNote, int AppliesTo, int SortOrder) : IRequest<RefundReasonDto>;

public class CreateRefundReasonHandler(
    WTFDbContext db,
    IHttpContextAccessor httpContextAccessor,
    IAuditService auditService) : IRequestHandler<CreateRefundReasonCommand, RefundReasonDto>
{
    public async Task<RefundReasonDto> Handle(CreateRefundReasonCommand request, CancellationToken cancellationToken)
    {
        var name = await RefundReasonRules.ValidateNameAsync(db, request.Name, null, cancellationToken);
        var appliesTo = RefundReasonRules.ValidateAppliesTo(request.AppliesTo);
        var userId = httpContextAccessor.HttpContext!.User.GetUserId();

        var reason = new RefundReason
        {
            Name = name,
            RequiresNote = request.RequiresNote,
            AppliesTo = appliesTo,
            SortOrder = request.SortOrder,
            IsActive = true,
            IsSystem = false,
            CreatedAt = DateTime.UtcNow,
            CreatedBy = userId
        };

        db.RefundReasons.Add(reason);
        await db.SaveChangesAsync(cancellationToken);

        await auditService.LogAsync(
            AuditAction.RefundReasonCreated,
            AuditEntityType.RefundReason,
            reason.Id.ToString(),
            newValues: new { reason.Name, reason.RequiresNote, reason.AppliesTo, reason.SortOrder },
            userId: userId,
            cancellationToken: cancellationToken);

        return RefundReasonRules.ToDto(reason);
    }
}
