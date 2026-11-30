using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Diagnostics;
using WTF.Domain.Data;
using WTF.Domain.Entities;
using WTF.Tests.Infrastructure;

namespace WTF.Tests.Database;

public class ModelWarningsTests
{
    private sealed class NoConfiguringContext(DbContextOptions<WTFDbContext> options) : WTFDbContext(options)
    {
        protected override void OnConfiguring(DbContextOptionsBuilder optionsBuilder)
        {
        }
    }

    [Fact]
    public void Model_builds_without_mapped_then_ignored_warnings()
    {
        var options = new DbContextOptionsBuilder<WTFDbContext>()
            .UseInMemoryDatabase(TestDb.NewName())
            .ConfigureWarnings(w => w.Throw(
                CoreEventId.MappedPropertyIgnoredWarning,
                CoreEventId.MappedEntityTypeIgnoredWarning,
                CoreEventId.MappedNavigationIgnoredWarning))
            .Options;

        using var db = new NoConfiguringContext(options);

        var entityType = db.Model.FindEntityType(typeof(Item));
        Assert.NotNull(entityType);
        Assert.Null(entityType.FindProperty(nameof(Item.CurrentQuantity)));
    }
}
