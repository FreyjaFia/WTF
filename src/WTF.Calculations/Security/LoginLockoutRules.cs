namespace WTF.Calculations.Security;

public readonly record struct LoginEvent(DateTime At, bool Succeeded);

// The one rule for password guessing: 5 wrong passwords within 15 minutes lock the typed username for 15 minutes. A right
// password (after a lock ends) starts the count again. The same rule covers names that do not exist, so a lock never tells
// anyone which names are real.
public static class LoginLockoutRules
{
    public const int MaxFailures = 5;

    public const int AddressLimitPerMinute = 20;

    public static readonly TimeSpan FailureWindow = TimeSpan.FromMinutes(15);

    public static readonly TimeSpan LockDuration = TimeSpan.FromMinutes(15);

    // Events older than this can no longer change the answer, so callers load no more than this.
    public static readonly TimeSpan History = FailureWindow + LockDuration + TimeSpan.FromMinutes(10);

    public const int MaxUsernameKeyLength = 50;

    public static string KeyFor(string? typedUsername)
    {
        var key = (typedUsername ?? string.Empty).Trim().ToLowerInvariant();
        return key.Length > MaxUsernameKeyLength ? key[..MaxUsernameKeyLength] : key;
    }

    // Events that were unlocked by an admin must be left out by the caller. Returns the end of the lock, or null when allowed.
    public static DateTime? LockedUntil(IEnumerable<LoginEvent> events, DateTime now)
    {
        var recent = new List<DateTime>();
        DateTime? lockedUntil = null;

        foreach (var login in events.OrderBy(e => e.At))
        {
            if (lockedUntil is { } until && login.At < until)
            {
                continue;
            }

            if (login.Succeeded)
            {
                recent.Clear();
                continue;
            }

            recent.RemoveAll(at => login.At - at > FailureWindow);
            recent.Add(login.At);

            if (recent.Count >= MaxFailures)
            {
                lockedUntil = login.At + LockDuration;
                recent.Clear();
            }
        }

        return lockedUntil is { } end && end > now ? end : null;
    }

    public static int RetryAfterSeconds(DateTime lockedUntil, DateTime now) =>
        Math.Max(1, (int)Math.Ceiling((lockedUntil - now).TotalSeconds));
}
