using MediatR;
using Microsoft.EntityFrameworkCore;
using WTF.Api.Common.Auth.Permissions;
using WTF.Api.Features.Auth;
using WTF.Api.Services;
using WTF.Calculations.Security;
using WTF.Domain.Data;

namespace WTF.Api.Features.Platform;

public record LockTenantUserCommand(Guid TenantId, Guid UserId, string? Reason) : IRequest<PlatformTenantUserDto>;

public record UnlockTenantUserCommand(Guid TenantId, Guid UserId) : IRequest<PlatformTenantUserDto>;

public class LockTenantUserHandler(WTFDbContext db, IPlatformAuditService audit, RolePermissionCache accessCache, ILoginThrottle throttle) : IRequestHandler<LockTenantUserCommand, PlatformTenantUserDto>
{
    public const int MaxReasonLength = 200;

    public async Task<PlatformTenantUserDto> Handle(LockTenantUserCommand request, CancellationToken cancellationToken)
    {
        db.UseTenant(request.TenantId);

        var user = await TenantUserLookup.FindAsync(db, request.TenantId, request.UserId, cancellationToken);
        var reason = request.Reason?.Trim();
        if (reason is { Length: > MaxReasonLength })
        {
            throw new InvalidOperationException($"The reason can be at most {MaxReasonLength} characters.");
        }

        user.PlatformLockedAt ??= DateTime.UtcNow;
        user.PlatformLockReason = string.IsNullOrEmpty(reason) ? null : reason;
        user.UpdatedAt = DateTime.UtcNow;

        var tokens = await db.RefreshTokens.IgnoreQueryFilters()
            .Where(t => t.UserId == user.Id && !t.IsRevoked)
            .ToListAsync(cancellationToken);
        foreach (var token in tokens)
        {
            token.IsRevoked = true;
        }

        await db.SaveChangesAsync(cancellationToken);
        accessCache.Forget();

        var detail = user.PlatformLockReason is null ? string.Empty : $" Reason: {user.PlatformLockReason}";
        await audit.LogAsync(PlatformActions.UserLocked, request.TenantId, $"Locked user '{user.Username}'; their sessions were ended.{detail}", cancellationToken: cancellationToken);

        return await TenantUserLookup.ToDtoAsync(user, throttle, cancellationToken);
    }
}

public class UnlockTenantUserHandler(WTFDbContext db, IPlatformAuditService audit, RolePermissionCache accessCache, ILoginThrottle throttle) : IRequestHandler<UnlockTenantUserCommand, PlatformTenantUserDto>
{
    public async Task<PlatformTenantUserDto> Handle(UnlockTenantUserCommand request, CancellationToken cancellationToken)
    {
        db.UseTenant(request.TenantId);

        var user = await TenantUserLookup.FindAsync(db, request.TenantId, request.UserId, cancellationToken);
        var wasLocked = user.PlatformLockedAt is not null;

        user.PlatformLockedAt = null;
        user.PlatformLockReason = null;
        user.UpdatedAt = DateTime.UtcNow;

        await db.SaveChangesAsync(cancellationToken);
        accessCache.Forget();

        var cleared = await throttle.UnlockAsync(LoginLockoutRules.KeyFor(user.Username), cancellationToken);
        var detail = (wasLocked, cleared) switch
        {
            (true, > 0) => "Removed the platform lock and cleared the wrong-password lock.",
            (true, _) => "Removed the platform lock.",
            (false, > 0) => "Cleared the wrong-password lock.",
            _ => "Nothing was locked."
        };
        await audit.LogAsync(PlatformActions.UserUnlocked, request.TenantId, $"Unlocked user '{user.Username}'. {detail}", cancellationToken: cancellationToken);

        return await TenantUserLookup.ToDtoAsync(user, throttle, cancellationToken);
    }
}

internal static class TenantUserLookup
{
    public static async Task<Domain.Entities.User> FindAsync(WTFDbContext db, Guid tenantId, Guid userId, CancellationToken cancellationToken)
    {
        var user = await db.Users.IgnoreQueryFilters()
            .Include(u => u.Role)
            .FirstOrDefaultAsync(u => u.Id == userId && u.TenantId == tenantId, cancellationToken)
            ?? throw new KeyNotFoundException("User not found in this shop.");

        if (user.Username.StartsWith(Features.OrderLinks.SubmitPublicOrderHandler.SystemUsername, StringComparison.Ordinal))
        {
            throw new InvalidOperationException("That is a system account.");
        }

        return user;
    }

    public static async Task<PlatformTenantUserDto> ToDtoAsync(Domain.Entities.User user, ILoginThrottle throttle, CancellationToken cancellationToken)
    {
        DateTime? until = await throttle.LockedUntilAsync(LoginLockoutRules.KeyFor(user.Username), cancellationToken);
        return new PlatformTenantUserDto(user.Id, user.Username, user.FirstName, user.LastName, user.Role.Name, user.IsActive, user.PlatformLockedAt is not null, user.PlatformLockReason, until);
    }
}
