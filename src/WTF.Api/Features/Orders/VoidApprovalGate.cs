using Microsoft.EntityFrameworkCore;
using WTF.Api.Common.Auth.Permissions;
using WTF.Api.Common.Tenancy;
using WTF.Api.Features.Audit.Enums;
using WTF.Api.Features.Auth;
using WTF.Api.Features.Notifications;
using WTF.Api.Services;
using WTF.Calculations.Orders;
using WTF.Calculations.Security;
using WTF.Domain.Data;

namespace WTF.Api.Features.Orders;

public sealed class VoidApprovalException(string code, int statusCode, string message) : Exception(message)
{
    public string Code { get; } = code;

    public int StatusCode { get; } = statusCode;
}

public sealed record ManagerCredentials(string? Username, string? Password);

public sealed record ApprovalDecision(Guid? ApprovedBy, DateTime? ApprovedAt, byte Mode)
{
    public static readonly ApprovalDecision NotNeeded = new(null, null, VoidApprovalRules.ApprovalNone);
}

public interface IVoidApprovalGate
{
    Task<ApprovalDecision> ResolveAsync(Guid orderId, Guid requesterId, ManagerCredentials? credentials, CancellationToken cancellationToken);
}

// The one answer to "may this person void this order now": the shop's setting, the person's permission and, when a manager has
// to sign off on the spot, the manager's name and password checked with the same lock as the sign-in.
public sealed class VoidApprovalGate(
    WTFDbContext db,
    IHttpContextAccessor httpContextAccessor,
    ILoginThrottle throttle,
    INotificationAudience audience,
    IAuditService auditService,
    TimeProvider clock) : IVoidApprovalGate
{
    private static readonly string DummyHash = BCrypt.Net.BCrypt.HashPassword("not-a-real-password");

    public async Task<ApprovalDecision> ResolveAsync(
        Guid orderId, Guid requesterId, ManagerCredentials? credentials, CancellationToken cancellationToken)
    {
        var order = await db.Orders
            .AsNoTracking()
            .Where(o => o.Id == orderId)
            .Select(o => new { o.StatusId, o.BranchId })
            .FirstOrDefaultAsync(cancellationToken);
        if (order is null || RefundRules.KindFor(order.StatusId) is not { } kind)
        {
            return ApprovalDecision.NotNeeded;
        }

        var settings = await TenantSettingsLookup.LoadVoidApprovalAsync(db, cancellationToken);
        if (!VoidApprovalRules.NeedsApproval(settings.Mode, kind, canVoidDirectly: false))
        {
            return ApprovalDecision.NotNeeded;
        }

        if (PermissionChecks.Has(httpContextAccessor.HttpContext?.User, PermissionKeys.OrdersVoidDirect))
        {
            return new ApprovalDecision(null, null, VoidApprovalRules.ApprovalDirect);
        }

        if (credentials is null || string.IsNullOrWhiteSpace(credentials.Username) || string.IsNullOrEmpty(credentials.Password))
        {
            throw new VoidApprovalException("approval_required", StatusCodes.Status403Forbidden, VoidApprovalRules.ApprovalRequiredMessage);
        }

        var manager = await VerifyManagerAsync(orderId, requesterId, order.BranchId, credentials, cancellationToken);
        return new ApprovalDecision(manager, clock.GetUtcNow().UtcDateTime, VoidApprovalRules.ApprovalOnTheSpot);
    }

    private async Task<Guid> VerifyManagerAsync(
        Guid orderId, Guid requesterId, Guid branchId, ManagerCredentials credentials, CancellationToken cancellationToken)
    {
        var typed = credentials.Username!.Trim();
        var key = LoginLockoutRules.KeyFor(typed);

        // Even the right password is refused while the name is locked, as at the sign-in.
        await throttle.EnsureNotLockedAsync(key, cancellationToken);

        var manager = await db.Users.FirstOrDefaultAsync(u => u.Username == typed && u.IsActive, cancellationToken);
        if (manager is null)
        {
            BCrypt.Net.BCrypt.Verify(credentials.Password!, DummyHash);
            await FailAsync(orderId, requesterId, null, "Unknown name", cancellationToken);
            await throttle.RecordFailureAsync(key, null, cancellationToken);
            throw Invalid();
        }

        if (!BCrypt.Net.BCrypt.Verify(credentials.Password!, manager.PasswordHash))
        {
            await FailAsync(orderId, requesterId, manager.Username, "Wrong password", cancellationToken);
            await throttle.RecordFailureAsync(key, manager, cancellationToken);
            throw Invalid();
        }

        var allowed = await audience.UserIdsAsync(
            new AudienceRequest(PermissionKeys.OrdersVoidApprove, branchId, ExceptUserId: requesterId, OnlyUsers: [manager.Id]),
            cancellationToken);
        if (allowed.Count == 0)
        {
            await FailAsync(orderId, requesterId, manager.Username, "Not allowed to approve", cancellationToken);
            throw Invalid();
        }

        await throttle.RecordSuccessAsync(key, manager, cancellationToken);
        return manager.Id;
    }

    private Task FailAsync(Guid orderId, Guid requesterId, string? managerUsername, string reason, CancellationToken cancellationToken) =>
        auditService.LogAsync(
            AuditAction.ManagerApprovalFailed,
            AuditEntityType.Order,
            orderId.ToString(),
            newValues: new { ManagerUsername = managerUsername, Reason = reason },
            userId: requesterId,
            cancellationToken: cancellationToken);

    private static VoidApprovalException Invalid() =>
        new("approval_invalid", StatusCodes.Status400BadRequest, VoidApprovalRules.ApprovalInvalidMessage);
}
