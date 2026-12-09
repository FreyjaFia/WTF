using Microsoft.EntityFrameworkCore;
using WTF.Api.Features.Audit.Enums;
using WTF.Api.Features.Notifications;
using WTF.Api.Services;
using WTF.Calculations.Security;
using WTF.Domain.Data;
using WTF.Domain.Entities;

namespace WTF.Api.Features.Auth;

public sealed class LoginLockedException(DateTime lockedUntil, int retryAfterSeconds) : Exception("This account is locked after too many wrong passwords.")
{
    public DateTime LockedUntil { get; } = lockedUntil;

    public int RetryAfterSeconds { get; } = retryAfterSeconds;
}

public interface ILoginThrottle
{
    Task<DateTime?> LockedUntilAsync(string usernameKey, CancellationToken cancellationToken);

    Task EnsureNotLockedAsync(string usernameKey, CancellationToken cancellationToken);

    Task RecordFailureAsync(string usernameKey, User? user, CancellationToken cancellationToken);

    Task RecordSuccessAsync(string usernameKey, User user, CancellationToken cancellationToken);

    Task<int> UnlockAsync(string usernameKey, CancellationToken cancellationToken);

    Task<Dictionary<string, DateTime>> LockedAsync(CancellationToken cancellationToken);

    Task<int> DeleteOldAsync(DateTime olderThanUtc, CancellationToken cancellationToken);
}

// Every password check (sign in, change password, a manager's approval later) asks here, so none of them is a way around the
// lock. The counters are keyed by the typed username, whether or not it exists, so a lock never shows which names are real.
public sealed class LoginThrottle(
    WTFDbContext db,
    TimeProvider clock,
    IHttpContextAccessor httpContextAccessor,
    IAuditService auditService,
    INotificationAudience audience,
    INotificationService notifications) : ILoginThrottle
{
    public async Task<DateTime?> LockedUntilAsync(string usernameKey, CancellationToken cancellationToken)
    {
        var now = Now();
        var since = now - LoginLockoutRules.History;
        var events = await db.LoginAttempts
            .AsNoTracking()
            .Where(a => a.UsernameKey == usernameKey && a.AttemptedAt >= since && a.ClearedAt == null)
            .Select(a => new LoginEvent(a.AttemptedAt, a.Succeeded))
            .ToListAsync(cancellationToken);

        return LoginLockoutRules.LockedUntil(events, now);
    }

    public async Task EnsureNotLockedAsync(string usernameKey, CancellationToken cancellationToken)
    {
        if (await LockedUntilAsync(usernameKey, cancellationToken) is { } until)
        {
            throw new LoginLockedException(until, LoginLockoutRules.RetryAfterSeconds(until, Now()));
        }
    }

    public async Task RecordFailureAsync(string usernameKey, User? user, CancellationToken cancellationToken)
    {
        db.LoginAttempts.Add(Attempt(usernameKey, user, succeeded: false));
        await db.SaveChangesAsync(cancellationToken);

        var lockedUntil = await LockedUntilAsync(usernameKey, cancellationToken);

        if (user is not null)
        {
            await auditService.LogAsync(
                AuditAction.UserLoginFailed,
                AuditEntityType.User,
                user.Id.ToString(),
                newValues: new { user.Username, Reason = "Wrong password" },
                userId: user.Id,
                cancellationToken: cancellationToken);

            if (lockedUntil is not null)
            {
                await AnnounceLockAsync(user, cancellationToken);
            }
        }

        if (lockedUntil is { } until)
        {
            throw new LoginLockedException(until, LoginLockoutRules.RetryAfterSeconds(until, Now()));
        }
    }

    public async Task RecordSuccessAsync(string usernameKey, User user, CancellationToken cancellationToken)
    {
        db.LoginAttempts.Add(Attempt(usernameKey, user, succeeded: true));
        await db.SaveChangesAsync(cancellationToken);
    }

    public async Task<int> UnlockAsync(string usernameKey, CancellationToken cancellationToken)
    {
        var now = Now();
        var since = now - LoginLockoutRules.History;
        var failures = await db.LoginAttempts
            .Where(a => a.UsernameKey == usernameKey && a.AttemptedAt >= since && a.ClearedAt == null && !a.Succeeded)
            .ToListAsync(cancellationToken);
        foreach (var failure in failures)
        {
            failure.ClearedAt = now;
        }

        await db.SaveChangesAsync(cancellationToken);
        return failures.Count;
    }

    public async Task<Dictionary<string, DateTime>> LockedAsync(CancellationToken cancellationToken)
    {
        var now = Now();
        var since = now - LoginLockoutRules.History;
        var candidates = await db.LoginAttempts
            .AsNoTracking()
            .Where(a => a.AttemptedAt >= since && a.ClearedAt == null && !a.Succeeded)
            .GroupBy(a => a.UsernameKey)
            .Where(g => g.Count() >= LoginLockoutRules.MaxFailures)
            .Select(g => g.Key)
            .ToListAsync(cancellationToken);
        if (candidates.Count == 0)
        {
            return [];
        }

        var events = await db.LoginAttempts
            .AsNoTracking()
            .Where(a => candidates.Contains(a.UsernameKey) && a.AttemptedAt >= since && a.ClearedAt == null)
            .Select(a => new { a.UsernameKey, a.AttemptedAt, a.Succeeded })
            .ToListAsync(cancellationToken);

        var locked = new Dictionary<string, DateTime>();
        foreach (var group in events.GroupBy(e => e.UsernameKey))
        {
            if (LoginLockoutRules.LockedUntil(group.Select(e => new LoginEvent(e.AttemptedAt, e.Succeeded)), now) is { } until)
            {
                locked[group.Key] = until;
            }
        }

        return locked;
    }

    public Task<int> DeleteOldAsync(DateTime olderThanUtc, CancellationToken cancellationToken) =>
        db.LoginAttempts.Where(a => a.AttemptedAt < olderThanUtc).ExecuteDeleteAsync(cancellationToken);

    private async Task AnnounceLockAsync(User user, CancellationToken cancellationToken)
    {
        // Only the failure that closes the count announces; later tries during the lock are refused before they get here.
        await auditService.LogAsync(
            AuditAction.UserLocked,
            AuditEntityType.User,
            user.Id.ToString(),
            newValues: new { user.Username, Failures = LoginLockoutRules.MaxFailures },
            userId: user.Id,
            cancellationToken: cancellationToken);

        var recipients = await audience.UserIdsAsync(new AudienceRequest("users.write", ExceptUserId: user.Id), cancellationToken);
        await notifications.NotifyAsync(
            recipients,
            new NotificationMessage(
                NotificationKinds.UserLocked,
                NotificationSeverity.Warning,
                SecurityAlertRules.LockedTitle,
                SecurityAlertRules.LockedBody($"{user.FirstName} {user.LastName}"),
                $"/management/users/edit/{user.Id}",
                user.Id),
            cancellationToken);
    }

    private LoginAttempt Attempt(string usernameKey, User? user, bool succeeded) => new()
    {
        UsernameKey = usernameKey,
        IpAddress = httpContextAccessor.HttpContext?.Connection.RemoteIpAddress?.ToString(),
        AttemptedAt = Now(),
        Succeeded = succeeded,
        UserId = user?.Id
    };

    private DateTime Now() => clock.GetUtcNow().UtcDateTime;
}
