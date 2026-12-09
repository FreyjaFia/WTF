using MediatR;
using Microsoft.EntityFrameworkCore;
using WTF.Api.Common.Extensions;
using WTF.Api.Features.Audit.Enums;
using WTF.Api.Features.Auth;
using WTF.Api.Services;
using WTF.Calculations.Security;
using WTF.Domain.Data;

namespace WTF.Api.Features.Users;

public record UnlockUserCommand(Guid Id) : IRequest<bool>;

public class UnlockUserHandler(
    WTFDbContext db,
    IHttpContextAccessor httpContextAccessor,
    IAuditService auditService,
    ILoginThrottle throttle) : IRequestHandler<UnlockUserCommand, bool>
{
    public async Task<bool> Handle(UnlockUserCommand request, CancellationToken cancellationToken)
    {
        var actorUserId = httpContextAccessor.HttpContext!.User.GetUserId();
        var user = await UserBranchVisibility.VisibleTo(db, actorUserId).AsNoTracking().FirstOrDefaultAsync(u => u.Id == request.Id, cancellationToken);
        if (user == null)
        {
            return false;
        }

        await throttle.UnlockAsync(LoginLockoutRules.KeyFor(user.Username), cancellationToken);

        await auditService.LogAsync(
            action: AuditAction.UserUnlocked,
            entityType: AuditEntityType.User,
            entityId: user.Id.ToString(),
            newValues: new { user.Username },
            userId: actorUserId,
            cancellationToken: cancellationToken);

        return true;
    }
}
