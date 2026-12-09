using MediatR;
using Microsoft.EntityFrameworkCore;
using WTF.Api.Common.Extensions;
using WTF.Api.Features.Audit.Enums;
using WTF.Api.Features.Refunds.DTOs;
using WTF.Api.Services;
using WTF.Domain.Data;

namespace WTF.Api.Features.Refunds;

public record DeactivateRefundReasonCommand(int Id) : IRequest<RefundReasonDto?>;

public record RestoreRefundReasonCommand(int Id) : IRequest<RefundReasonDto?>;

public class DeactivateRefundReasonHandler(
    WTFDbContext db,
    IHttpContextAccessor httpContextAccessor,
    IAuditService auditService) : IRequestHandler<DeactivateRefundReasonCommand, RefundReasonDto?>
{
    public async Task<RefundReasonDto?> Handle(DeactivateRefundReasonCommand request, CancellationToken cancellationToken)
    {
        var reason = await db.RefundReasons.FirstOrDefaultAsync(r => r.Id == request.Id, cancellationToken);
        if (reason is null)
        {
            return null;
        }

        if (reason.IsSystem)
        {
            throw new InvalidOperationException($"\"{reason.Name}\" is a built-in reason and cannot be deactivated.");
        }

        if (!reason.IsActive)
        {
            return RefundReasonRules.ToDto(reason);
        }

        var userId = httpContextAccessor.HttpContext!.User.GetUserId();
        reason.IsActive = false;
        reason.UpdatedAt = DateTime.UtcNow;
        reason.UpdatedBy = userId;
        await db.SaveChangesAsync(cancellationToken);

        await auditService.LogAsync(
            AuditAction.RefundReasonDeactivated,
            AuditEntityType.RefundReason,
            reason.Id.ToString(),
            oldValues: new { IsActive = true },
            newValues: new { reason.Name, IsActive = false },
            userId: userId,
            cancellationToken: cancellationToken);

        return RefundReasonRules.ToDto(reason);
    }
}

public class RestoreRefundReasonHandler(
    WTFDbContext db,
    IHttpContextAccessor httpContextAccessor,
    IAuditService auditService) : IRequestHandler<RestoreRefundReasonCommand, RefundReasonDto?>
{
    public async Task<RefundReasonDto?> Handle(RestoreRefundReasonCommand request, CancellationToken cancellationToken)
    {
        var reason = await db.RefundReasons.FirstOrDefaultAsync(r => r.Id == request.Id, cancellationToken);
        if (reason is null)
        {
            return null;
        }

        if (reason.IsActive)
        {
            return RefundReasonRules.ToDto(reason);
        }

        var userId = httpContextAccessor.HttpContext!.User.GetUserId();
        reason.IsActive = true;
        reason.UpdatedAt = DateTime.UtcNow;
        reason.UpdatedBy = userId;
        await db.SaveChangesAsync(cancellationToken);

        await auditService.LogAsync(
            AuditAction.RefundReasonRestored,
            AuditEntityType.RefundReason,
            reason.Id.ToString(),
            oldValues: new { IsActive = false },
            newValues: new { reason.Name, IsActive = true },
            userId: userId,
            cancellationToken: cancellationToken);

        return RefundReasonRules.ToDto(reason);
    }
}
