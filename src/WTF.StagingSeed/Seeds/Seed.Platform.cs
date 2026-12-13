using Microsoft.EntityFrameworkCore;
using WTF.Domain.Entities;

namespace WTF.StagingSeed;

internal static partial class Seed
{
    private static async Task SeedPlatformAsync()
    {
        await using var db = new SeedContext(options, shopId);
        if (!await db.PlatformAdmins.AnyAsync(p => p.Username == PlatformUsername))
        {
            db.PlatformAdmins.Add(new PlatformAdmin { Username = PlatformUsername, PasswordHash = hash, IsActive = true, CreatedAt = now });
            await db.SaveChangesAsync();
            added.Add($"platform admin {PlatformUsername}");
        }
    }
}
