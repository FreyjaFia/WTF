using Microsoft.EntityFrameworkCore;
using WTF.Api.Common.Auth;
using WTF.Api.Features.Inventory;
using WTF.Api.Features.Items;
using WTF.Domain.Data;
using WTF.Domain.Entities;
using WTF.Domain.Tenancy;
using WTF.Tests.Database;
using WTF.Tests.Infrastructure;

namespace WTF.Tests.Branches;

public class ItemStockedAtDatabaseTests
{
    private static readonly Guid Tenant = TenantDefaults.DefaultTenantId;

    private sealed record Shop(SqlTestDatabase Database, Guid UserId, Guid Makati, Guid Cebu, Guid Milk);

    private static async Task<Shop> OpenShopAsync(decimal makatiQuantity = 0m, decimal cebuQuantity = 0m)
    {
        var database = await SqlTestDatabase.CreateAsync();
        var user = await SqlSeed.UserAsync(database);
        await using var db = database.CreateContext();
        var makati = await db.Branches.Where(b => b.IsMain).Select(b => b.Id).SingleAsync();
        var cebu = SqlTestDatabase.MainBranch(Tenant, "CEB");
        cebu.IsMain = false;
        cebu.Name = "Cebu";
        db.Branches.Add(cebu);
        var milk = new Item
        {
            Id = Guid.NewGuid(),
            Name = "Oat Milk",
            UnitName = "milliliter",
            IsActive = true,
            CreatedAt = DateTime.UtcNow,
            CreatedBy = user.Id
        };
        db.Items.Add(milk);
        await db.SaveChangesAsync();
        db.ItemBranchStocks.RemoveRange(await db.ItemBranchStocks.ToListAsync());
        await db.SaveChangesAsync();
        db.ItemBranchStocks.AddRange(
            new ItemBranchStock { Id = Guid.NewGuid(), TenantId = Tenant, ItemId = milk.Id, BranchId = makati, CurrentQuantity = makatiQuantity },
            new ItemBranchStock { Id = Guid.NewGuid(), TenantId = Tenant, ItemId = milk.Id, BranchId = cebu.Id, CurrentQuantity = cebuQuantity });
        await db.SaveChangesAsync();
        return new Shop(database, user.Id, makati, cebu.Id, milk.Id);
    }

    private static WTFDbContext AsAll(Shop shop) =>
        shop.Database.CreateContext(new FixedTenant(Tenant), new FixedBranch([shop.Makati, shop.Cebu], null, false));

    private static SetItemStockedAtHandler Handler(WTFDbContext db, Guid userId, string role = AppRoles.Admin) =>
        new(db, TestRequest.As(userId, role, "UTC"), TestFakes.Audit(), TestFakes.Alerts(db));

    private static async Task<ItemBranchStock> RowAsync(Shop shop, Guid branch)
    {
        await using var db = shop.Database.CreateContext();
        return await db.ItemBranchStocks.IgnoreQueryFilters().SingleAsync(s => s.ItemId == shop.Milk && s.BranchId == branch);
    }

    [SqlFact]
    public async Task ANewRow_IsStockedByDefault_AndAnExplicitNotStockedIsKept()
    {
        var shop = await OpenShopAsync();
        await using var db = shop.Database.CreateContext();
        var other = new Item { Id = Guid.NewGuid(), Name = "Ube Syrup", UnitName = "bottle", IsActive = true, CreatedAt = DateTime.UtcNow, CreatedBy = shop.UserId };
        db.Items.Add(other);
        await db.SaveChangesAsync();
        db.ItemBranchStocks.Add(new ItemBranchStock { Id = Guid.NewGuid(), TenantId = Tenant, ItemId = other.Id, BranchId = shop.Cebu, IsStocked = false });
        await db.SaveChangesAsync();

        await using var check = shop.Database.CreateContext();
        (await check.ItemBranchStocks.IgnoreQueryFilters().SingleAsync(s => s.ItemId == other.Id && s.BranchId == shop.Cebu)).IsStocked.ShouldBeFalse();
        (await check.ItemBranchStocks.IgnoreQueryFilters().AllAsync(s => s.ItemId != shop.Milk || s.IsStocked)).ShouldBeTrue();
    }

    [SqlFact]
    public async Task UntickingABranchWithNoStock_KeepsTheRow_AndTheOtherBranchStocked()
    {
        var shop = await OpenShopAsync();
        await using var db = AsAll(shop);

        await Handler(db, shop.UserId).Handle(new SetItemStockedAtCommand(shop.Milk, [shop.Makati]), CancellationToken.None);

        (await RowAsync(shop, shop.Cebu)).IsStocked.ShouldBeFalse();
        (await RowAsync(shop, shop.Makati)).IsStocked.ShouldBeTrue();
    }

    [SqlFact]
    public async Task UntickingABranchThatHoldsStock_IsRefused_AndNamesTheBranch()
    {
        var shop = await OpenShopAsync(cebuQuantity: 300m);
        await using var db = AsAll(shop);

        var error = await Should.ThrowAsync<InvalidOperationException>(() =>
            Handler(db, shop.UserId).Handle(new SetItemStockedAtCommand(shop.Milk, [shop.Makati]), CancellationToken.None));

        error.Message.ShouldContain("CEB");
        (await RowAsync(shop, shop.Cebu)).IsStocked.ShouldBeTrue();
    }

    [SqlFact]
    public async Task UntickingEveryBranch_IsRefused()
    {
        var shop = await OpenShopAsync();
        await using var db = AsAll(shop);

        await Should.ThrowAsync<InvalidOperationException>(() =>
            Handler(db, shop.UserId).Handle(new SetItemStockedAtCommand(shop.Milk, []), CancellationToken.None));

        (await RowAsync(shop, shop.Makati)).IsStocked.ShouldBeTrue();
        (await RowAsync(shop, shop.Cebu)).IsStocked.ShouldBeTrue();
    }

    [SqlFact]
    public async Task AMissingItem_AnswersNull()
    {
        var shop = await OpenShopAsync();
        await using var db = AsAll(shop);

        (await Handler(db, shop.UserId).Handle(new SetItemStockedAtCommand(Guid.NewGuid(), [shop.Makati]), CancellationToken.None)).ShouldBeNull();
    }

    [SqlFact]
    public async Task ALimitedUser_SpeaksOnlyForTheirOwnBranch_AndOtherBranchesKeepTheirValue()
    {
        var shop = await OpenShopAsync();
        await using var db = shop.Database.CreateContext(new FixedTenant(Tenant), new FixedBranch([shop.Makati], shop.Makati, true));

        await Handler(db, shop.UserId, AppRoles.StockManager).Handle(new SetItemStockedAtCommand(shop.Milk, [shop.Cebu]), CancellationToken.None);

        (await RowAsync(shop, shop.Makati)).IsStocked.ShouldBeFalse();
        (await RowAsync(shop, shop.Cebu)).IsStocked.ShouldBeTrue();
    }

    [SqlFact]
    public async Task ASaleThatNeedsAnItemNotStockedAtTheBranch_IsLeftOutOfStockChecks()
    {
        var shop = await OpenShopAsync();
        await using (var db = AsAll(shop))
        {
            await Handler(db, shop.UserId).Handle(new SetItemStockedAtCommand(shop.Milk, [shop.Cebu]), CancellationToken.None);
        }

        await using var check = shop.Database.CreateContext();
        (await StockedAt.NotStockedItemIdsAsync(check, shop.Makati, [shop.Milk], CancellationToken.None)).ShouldContain(shop.Milk);
        (await RowAsync(shop, shop.Makati)).CurrentQuantity.ShouldBe(0m);
    }
}
