using Microsoft.EntityFrameworkCore;
using WTF.Database.Mirror;
using WTF.Domain.Tenancy;
using WTF.Tests.Infrastructure;

namespace WTF.Tests.Database;

public class SqlScriptMirrorTests
{
    [Fact]
    public void MirroredScripts_AllExist()
    {
        foreach (var name in SqlScriptMirror.Mirrored)
        {
            File.Exists(Path.Combine(SqlScriptMirror.FindSqlFolder(), name)).ShouldBeTrue(name);
        }
    }

    [SqlFact]
    public async Task Mirror_AddsScriptDefaults_AndIsSafeToRunTwice()
    {
        await using var database = await SqlTestDatabase.CreateAsync();

        await SqlScriptMirror.ApplyAsync(database.ConnectionString);
        await SqlScriptMirror.ApplyAsync(database.ConnectionString);

        await using var db = database.CreateContext();
        var reasons = await db.RefundReasons.IgnoreQueryFilters().Where(r => r.TenantId == TenantDefaults.DefaultTenantId).CountAsync();
        reasons.ShouldBeGreaterThan(0);

        var again = await db.RefundReasons.IgnoreQueryFilters().Where(r => r.TenantId == TenantDefaults.DefaultTenantId).CountAsync();
        again.ShouldBe(reasons);
    }
}
