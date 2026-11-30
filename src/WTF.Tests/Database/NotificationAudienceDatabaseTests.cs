using Microsoft.EntityFrameworkCore;
using WTF.Api.Features.Branches.Enums;
using WTF.Api.Features.Notifications;
using WTF.Domain.Entities;
using WTF.Domain.Tenancy;
using WTF.Tests.Infrastructure;

namespace WTF.Tests.Database;

public class NotificationAudienceDatabaseTests
{
    private static readonly FixedTenant Shop = new(TenantDefaults.DefaultTenantId);

    private sealed record World(
        SqlTestDatabase Database,
        User Owner,
        User Admin,
        User Cashier,
        User Viewer,
        User StockManager,
        User Kitchen,
        User Barista,
        Guid MainBranchId);

    private static async Task<World> SeedAsync(bool boardOn = true)
    {
        var database = await SqlTestDatabase.CreateAsync();
        var owner = await SqlSeed.UserAsync(database, "owner", roleId: 4);
        var admin = await SqlSeed.UserAsync(database, "admin", roleId: 1);
        var cashier = await SqlSeed.UserAsync(database, "cashier", roleId: 2);
        var viewer = await SqlSeed.UserAsync(database, "viewer", roleId: 3);
        var stock = await SqlSeed.UserAsync(database, "stockmgr", roleId: 6);
        var kitchen = await SqlSeed.UserAsync(database, "kitchen", roleId: 7);

        await using var db = database.CreateContext();
        var role = new UserRole { Name = "Barista", IsSystem = false, TenantId = TenantDefaults.DefaultTenantId, CreatedAt = DateTime.UtcNow };
        db.UserRoles.Add(role);
        await db.SaveChangesAsync();
        db.RolePermissions.AddRange(
            new RolePermission { RoleId = role.Id, PermissionKey = "kitchen.read" },
            new RolePermission { RoleId = role.Id, PermissionKey = "kitchen.update" });
        db.TenantSettings.Add(new TenantSetting
        {
            TenantId = TenantDefaults.DefaultTenantId,
            ShopName = "Kape Barako",
            PrimaryColor = "#6f4e37",
            TimeZone = "Asia/Manila",
            CurrencySymbol = "P",
            CurrencyCode = "PHP",
            CurrencyDecimals = 2,
            KitchenBoardEnabled = boardOn,
            KitchenAlertsEnabled = true
        });
        await db.SaveChangesAsync();

        var barista = await SqlSeed.UserAsync(database, "barista", roleId: role.Id);
        var main = await db.Branches.Select(b => b.Id).SingleAsync();
        return new World(database, owner, admin, cashier, viewer, stock, kitchen, barista, main);
    }

    private static async Task<List<AudienceMember>> AskAsync(World w, AudienceRequest request)
    {
        await using var db = w.Database.CreateContext(Shop);
        return await new NotificationAudience(db).ForAsync(request, CancellationToken.None);
    }

    private static HashSet<Guid> Ids(IEnumerable<AudienceMember> members) => [.. members.Select(m => m.UserId)];

    [SqlFact]
    public async Task OrderWrite_GoesToThePeopleWhoTakeOrders_NotToViewersKitchenOrStock()
    {
        var w = await SeedAsync();
        await using var _ = w.Database;

        var told = Ids(await AskAsync(w, new AudienceRequest("orders.write", w.MainBranchId)));

        told.ShouldBe([w.Owner.Id, w.Admin.Id, w.Cashier.Id], ignoreOrder: true);
    }

    [SqlFact]
    public async Task ACustomRole_IsToldWhenItHoldsTheKey_AndNotWhenItDoesNot()
    {
        var w = await SeedAsync();
        await using var _ = w.Database;

        Ids(await AskAsync(w, new AudienceRequest("kitchen.update", w.MainBranchId))).ShouldContain(w.Barista.Id);
        Ids(await AskAsync(w, new AudienceRequest("orders.write", w.MainBranchId))).ShouldNotContain(w.Barista.Id);
    }

    [SqlFact]
    public async Task APersonOfAnotherBranch_IsNotTold_ButSomeoneWhoSeesAllBranchesIs()
    {
        var w = await SeedAsync();
        await using var _ = w.Database;

        Guid second;
        await using (var db = w.Database.CreateContext())
        {
            var branch = SqlTestDatabase.MainBranch(TenantDefaults.DefaultTenantId, "MKT");
            branch.IsMain = false;
            branch.Name = "Market";
            db.Branches.Add(branch);
            await db.SaveChangesAsync();
            second = branch.Id;

            var limited = await db.Users.SingleAsync(u => u.Id == w.Cashier.Id);
            limited.BranchScope = (byte)BranchScopeEnum.Selected;
            db.UserBranches.Add(new UserBranch { UserId = limited.Id, BranchId = second, TenantId = TenantDefaults.DefaultTenantId, CreatedAt = DateTime.UtcNow });
            await db.SaveChangesAsync();
        }

        var main = Ids(await AskAsync(w, new AudienceRequest("orders.write", w.MainBranchId)));
        var market = Ids(await AskAsync(w, new AudienceRequest("orders.write", second)));

        main.ShouldNotContain(w.Cashier.Id);
        main.ShouldContain(w.Admin.Id);
        market.ShouldContain(w.Cashier.Id);
        market.ShouldContain(w.Admin.Id);
    }

    [SqlFact]
    public async Task TheActor_AndAnInactivePerson_AreNeverTold()
    {
        var w = await SeedAsync();
        await using var _ = w.Database;

        await using (var db = w.Database.CreateContext())
        {
            (await db.Users.SingleAsync(u => u.Id == w.Admin.Id)).IsActive = false;
            await db.SaveChangesAsync();
        }

        var told = Ids(await AskAsync(w, new AudienceRequest("orders.write", w.MainBranchId, ExceptUserId: w.Cashier.Id)));

        told.ShouldBe([w.Owner.Id], ignoreOrder: true);
    }

    [SqlFact]
    public async Task AMutedGroup_StopsTheAlert_ButSubscriptionAndHeldOrdersCannotBeMuted()
    {
        var w = await SeedAsync();
        await using var _ = w.Database;

        await using (var db = w.Database.CreateContext())
        {
            db.UserNotificationMutes.AddRange(
                new UserNotificationMute { UserId = w.Cashier.Id, GroupKey = NotificationGroups.Orders, TenantId = TenantDefaults.DefaultTenantId },
                new UserNotificationMute { UserId = w.Admin.Id, GroupKey = NotificationGroups.Subscription, TenantId = TenantDefaults.DefaultTenantId });
            await db.SaveChangesAsync();
        }

        var orders = Ids(await AskAsync(w, new AudienceRequest("orders.write", w.MainBranchId, MuteGroup: NotificationGroups.Orders)));
        var billing = Ids(await AskAsync(w, new AudienceRequest("subscription.billing", MuteGroup: NotificationGroups.Subscription)));

        orders.ShouldNotContain(w.Cashier.Id);
        orders.ShouldContain(w.Admin.Id);
        billing.ShouldContain(w.Admin.Id);
    }

    [SqlFact]
    public async Task OnlyPeopleHoldingOrdersRead_AreMarkedAsAllowedToSeePrices()
    {
        var w = await SeedAsync();
        await using var _ = w.Database;

        var kitchenStaff = await AskAsync(w, new AudienceRequest("kitchen.update", w.MainBranchId));
        var cashiers = await AskAsync(w, new AudienceRequest("orders.write", w.MainBranchId));

        kitchenStaff.Single(m => m.UserId == w.Kitchen.Id).SeesPrices.ShouldBeFalse();
        kitchenStaff.Single(m => m.UserId == w.Barista.Id).SeesPrices.ShouldBeFalse();
        kitchenStaff.Single(m => m.UserId == w.Cashier.Id).SeesPrices.ShouldBeTrue();
        cashiers.ShouldAllBe(m => m.SeesPrices);
    }

    [SqlFact]
    public async Task WhenTheShopSwitchesTheBoardOff_NobodyIsToldAboutTheKitchen()
    {
        var w = await SeedAsync(boardOn: false);
        await using var _ = w.Database;

        (await AskAsync(w, new AudienceRequest("kitchen.update", w.MainBranchId))).ShouldBeEmpty();
        Ids(await AskAsync(w, new AudienceRequest("orders.write", w.MainBranchId))).ShouldContain(w.Cashier.Id);
    }

    [SqlFact]
    public async Task StockAlerts_GoToThePeopleWhoReadStock_AndWasteReviewToThoseWhoReviewIt()
    {
        var w = await SeedAsync();
        await using var _ = w.Database;

        var stock = Ids(await AskAsync(w, new AudienceRequest("stock.read", w.MainBranchId)));
        var review = Ids(await AskAsync(w, new AudienceRequest("stock.waste.review", w.MainBranchId)));

        stock.ShouldContain(w.StockManager.Id);
        stock.ShouldContain(w.Viewer.Id);
        stock.ShouldNotContain(w.Cashier.Id);
        review.ShouldBe([w.Owner.Id, w.Admin.Id], ignoreOrder: true);
    }

    [SqlFact]
    public async Task OnlyUsers_NarrowsTheAudience_ButNeverWidensIt()
    {
        var w = await SeedAsync();
        await using var _ = w.Database;

        var told = Ids(await AskAsync(w, new AudienceRequest("stock.read", w.MainBranchId, OnlyUsers: [w.Viewer.Id, w.Kitchen.Id])));

        told.ShouldBe([w.Viewer.Id]);
    }
}
