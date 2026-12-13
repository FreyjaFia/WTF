using Microsoft.EntityFrameworkCore;
using WTF.Domain.Data;
using WTF.Domain.Tenancy;

namespace WTF.StagingSeed;

// Demo data for the STAGING database only. Run by the "Build and Deploy" workflow after the SQL scripts.
//
//   STAGING_SQL        connection string of the staging database (required)
//   STAGING_PASSWORD   password for every demo account (required, at least 12 characters, never stored in the repo)
//
// Safe to run again and again: a row is added only when it does not exist yet, found by its name or code (orders and
// expenses by a "[staging seed]" note). Existing rows and passwords are never changed or deleted. The only edits to
// existing rows are on the shop settings, where empty fields are filled and Senior/PWD is switched on.
//
// Layout: this file starts the run and holds the shared state. Each area keeps its own data in Seeds/Seed.<Area>.cs and is
// listed in AreasAsync below, so features can add data without editing the same file.
internal static partial class Seed
{
    private const string PlatformUsername = "platformadmin";
    private const string OwnerUsername = "admin";
    private const string BranchManagerUsername = "bgcmgr";

    private static readonly Guid starterTenantId = new("00000000-0000-0000-0000-0000000000a2");
    private static readonly List<string> added = [];
    private static readonly DateTime now = DateTime.UtcNow;
    private static readonly Guid shopId = TenantDefaults.DefaultTenantId;

    private static DbContextOptions<WTFDbContext> options = null!;
    private static string hash = string.Empty;

    public static async Task<int> RunAsync()
    {
        var connectionString = Environment.GetEnvironmentVariable("STAGING_SQL");
        var password = Environment.GetEnvironmentVariable("STAGING_PASSWORD");
        if (string.IsNullOrWhiteSpace(connectionString) || string.IsNullOrEmpty(password) || password.Length < 12)
        {
            Console.Error.WriteLine("Set STAGING_SQL and STAGING_PASSWORD (at least 12 characters).");
            return 1;
        }

        options = new DbContextOptionsBuilder<WTFDbContext>().UseSqlServer(connectionString).Options;
        hash = BCrypt.Net.BCrypt.HashPassword(password);

        await using (var probe = new SeedContext(options, shopId))
        {
            if (!await probe.Tenants.AnyAsync(t => t.Id == shopId))
            {
                Console.Error.WriteLine("The default shop does not exist. Apply the SQL scripts in tools/sql first.");
                return 1;
            }
        }

        await SeedPlatformAsync();
        await SeedMainShopAsync();
        await SeedStarterShopAsync();
        await SeedStarterBulkAsync();
        await AreasAsync();

        Console.WriteLine(added.Count == 0 ? "Nothing to add, staging already has the demo data." : $"Added {added.Count} things:\n  " + string.Join("\n  ", added));
        return 0;
    }

    // One line per feature area added after the shops above exist (for example: await SeedBranchAwarenessAsync();).
    private static async Task AreasAsync()
    {
        await SeedBranchAwarenessAsync();
        await SeedBrandShopsAsync();
        await SeedOnboardingShopsAsync();
    }
}
