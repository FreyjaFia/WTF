using Microsoft.EntityFrameworkCore;
using System.Security.Cryptography;
using System.Text;
using WTF.Domain.Data;
using WTF.Domain.Entities;

namespace WTF.Api.Features.Onboarding;

public static class OwnerInviteService
{
    public const string None = "none";
    public const string Open = "open";
    public const string Accepted = "accepted";
    public const string Expired = "expired";
    public const string Revoked = "revoked";

    private const int ByteLength = 32;

    public static string NewToken()
    {
        return Convert.ToBase64String(RandomNumberGenerator.GetBytes(ByteLength))
            .TrimEnd('=')
            .Replace('+', '-')
            .Replace('/', '_');
    }

    public static string Hash(string token)
    {
        return Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(token))).ToLowerInvariant();
    }

    public static TimeSpan Lifetime(IConfiguration config)
    {
        var hours = config.GetValue("Onboarding:InviteHours", 72);
        return TimeSpan.FromHours(Math.Clamp(hours, 1, 24 * 14));
    }

    // A new invite replaces the open one, so "resend" always leaves exactly one live link.
    public static async Task<(string Token, DateTime ExpiresAt)> CreateAsync(
        WTFDbContext db, Guid tenantId, Guid userId, TimeSpan lifetime, DateTime now, CancellationToken cancellationToken)
    {
        await RevokeOpenAsync(db, tenantId, userId, now, cancellationToken);

        var token = NewToken();
        var expiresAt = now + lifetime;
        db.OwnerInvites.Add(new OwnerInvite
        {
            Id = Guid.NewGuid(),
            TenantId = tenantId,
            UserId = userId,
            TokenHash = Hash(token),
            ExpiresAt = expiresAt,
            CreatedAt = now
        });

        await db.SaveChangesAsync(cancellationToken);
        return (token, expiresAt);
    }

    public static async Task<int> RevokeOpenAsync(WTFDbContext db, Guid tenantId, Guid? userId, DateTime now, CancellationToken cancellationToken)
    {
        var open = db.OwnerInvites.IgnoreQueryFilters()
            .Where(i => i.TenantId == tenantId && (userId == null || i.UserId == userId) && i.UsedAt == null && i.RevokedAt == null);

        if (db.Database.IsRelational())
        {
            return await open.ExecuteUpdateAsync(s => s.SetProperty(i => i.RevokedAt, now), cancellationToken);
        }

        // Unit tests on the in-memory provider cannot run set-based updates.
        var rows = await open.ToListAsync(cancellationToken);
        foreach (var invite in rows)
        {
            invite.RevokedAt = now;
        }

        await db.SaveChangesAsync(cancellationToken);
        return rows.Count;
    }

    public static string StateOf(OwnerInvite? invite, DateTime now)
    {
        if (invite is null)
        {
            return None;
        }

        if (invite.UsedAt is not null)
        {
            return Accepted;
        }

        if (invite.RevokedAt is not null)
        {
            return Revoked;
        }

        return invite.ExpiresAt <= now ? Expired : Open;
    }
}
