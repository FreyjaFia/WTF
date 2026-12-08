using Microsoft.AspNetCore.SignalR;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging.Abstractions;
using NSubstitute;
using System.Text.RegularExpressions;
using WTF.Api.Common.Auth;
using WTF.Api.Features.Kitchen;
using WTF.Api.Features.Notifications;
using WTF.Api.Features.Orders;
using WTF.Api.Features.Orders.DTOs;
using WTF.Api.Features.Orders.Enums;
using WTF.Api.Hubs;
using WTF.Api.Services;
using WTF.Calculations.Kitchen;
using WTF.Domain.Data;
using WTF.Domain.Entities;
using WTF.Domain.Tenancy;
using WTF.Tests.Infrastructure;

namespace WTF.Tests.Database;

public class KitchenAlertPushDatabaseTests
{
    private static readonly FixedTenant Shop = new(TenantDefaults.DefaultTenantId);

    private sealed record Sent(string Token, string Title, string Body, IReadOnlyDictionary<string, string> Data);

    private sealed class World
    {
        public required SqlTestDatabase Database { get; init; }
        public required User Cashier { get; init; }
        public required User Manager { get; init; }
        public required User Kitchen { get; init; }
        public required User Viewer { get; init; }
        public required User StockManager { get; init; }
        public required Product Latte { get; init; }
        public required Product Mocha { get; init; }
        public IFcmPushClient Fcm { get; } = Substitute.For<IFcmPushClient>();
        public KitchenTicketBursts Bursts { get; } = new(TimeProvider.System);

        public List<Sent> Sent() => [.. Fcm.ReceivedCalls()
            .Where(c => c.GetMethodInfo().Name == "SendAsync")
            .Select(c =>
            {
                var a = c.GetArguments();
                return new Sent((string)a[0]!, (string)a[1]!, (string)a[2]!, (IReadOnlyDictionary<string, string>)a[3]!);
            })];

        public List<Sent> SentTo(User user) => [.. Sent().Where(s => s.Token == user.Username)];
    }

    private static async Task<World> SeedAsync(bool boardOn = true, bool alertsOn = true, bool pushChanges = false)
    {
        var database = await SqlTestDatabase.CreateAsync();
        var cashier = await SqlSeed.UserAsync(database, "cashier", roleId: 2);
        var manager = await SqlSeed.UserAsync(database, "manager", roleId: 2);
        var kitchen = await SqlSeed.UserAsync(database, "kitchen", roleId: 7);
        var viewer = await SqlSeed.UserAsync(database, "viewer", roleId: 3);
        var stock = await SqlSeed.UserAsync(database, "stockmgr", roleId: 6);
        var latte = await SqlSeed.ProductAsync(database, cashier.Id, "Latte", 150m);
        var mocha = await SqlSeed.ProductAsync(database, cashier.Id, "Mocha", 170m);

        await using var db = database.CreateContext();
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
            KitchenAlertsEnabled = alertsOn,
            KitchenPushChanges = pushChanges
        });
        foreach (var user in new[] { cashier, manager, kitchen, viewer, stock })
        {
            db.PushNotificationTokens.Add(new PushNotificationToken
            {
                Id = Guid.NewGuid(),
                UserId = user.Id,
                Token = user.Username,
                Platform = "android",
                IsActive = true,
                CreatedAt = DateTime.UtcNow,
                LastSeenAt = DateTime.UtcNow
            });
        }

        await db.SaveChangesAsync();

        var world = new World { Database = database, Cashier = cashier, Manager = manager, Kitchen = kitchen, Viewer = viewer, StockManager = stock, Latte = latte, Mocha = mocha };
        world.Fcm.IsConfigured.Returns(true);
        world.Fcm.SendAsync(default!, default!, default!, default, default).ReturnsForAnyArgs(true);
        return world;
    }

    private static PushNotificationService Push(World w, WTFDbContext db)
    {
        var huawei = Substitute.For<IHuaweiPushClient>();
        huawei.IsConfigured.Returns(false);
        return new PushNotificationService(db, w.Fcm, huawei, new NotificationAudience(db), w.Bursts, Substitute.For<IHubContext<NotificationHub>>(), NullLogger<PushNotificationService>.Instance);
    }

    private static async Task<Order> PlaceAsync(World w, params OrderItemRequestDto[] lines)
    {
        await using var db = w.Database.CreateContext(Shop);
        var placed = await TestFakes.CreateOrderHandler(db, TestRequest.As(w.Cashier.Id, AppRoles.Cashier))
            .Handle(new CreateOrderCommand { Items = [.. lines], Status = OrderStatusEnum.Pending }, CancellationToken.None);
        return await db.Orders.AsNoTracking().SingleAsync(o => o.Id == placed.Id);
    }

    private static OrderItemRequestDto Line(Product product, int quantity = 1) => new(product.Id, quantity, [], null, null);

    private static async Task TicketAsync(World w, Order order, Guid actor)
    {
        await using var db = w.Database.CreateContext(Shop);
        await Push(w, db).SendKitchenTicketAsync(order, actor, CancellationToken.None);
    }

    [SqlFact]
    public async Task ANewTicket_RingsTheKitchenAndCashiersOnTheBoard_WithLinesAndNoPrice_AndNeverTheActor()
    {
        var w = await SeedAsync();
        await using var _ = w.Database;
        var order = await PlaceAsync(w, Line(w.Latte, 2), Line(w.Mocha));

        await TicketAsync(w, order, w.Cashier.Id);

        w.SentTo(w.Kitchen).Single().Title.ShouldBe("Kitchen ticket #" + order.OrderNumber);
        w.SentTo(w.Kitchen).Single().Body.ShouldBe("2x Latte, 1x Mocha");
        w.SentTo(w.Kitchen).Single().Data["path"].ShouldBe("/kitchen");
        w.SentTo(w.Kitchen).Single().Data["type"].ShouldBe(PushTypes.KitchenOrder);
        w.SentTo(w.Manager).Count.ShouldBe(1);
        w.SentTo(w.Cashier).ShouldBeEmpty();
        w.SentTo(w.Viewer).ShouldBeEmpty();
        w.SentTo(w.StockManager).ShouldBeEmpty();
        w.Sent().ShouldAllBe(s => !s.Body.Contains("PHP") && !s.Title.Contains("PHP") && !Regex.IsMatch(s.Body, @"\d{7,}"));
    }

    [SqlFact]
    public async Task APushIsOnlySentWhileTheBoardIsOn_AndTheShopOptionIsOn()
    {
        var off = await SeedAsync(boardOn: false);
        await using var offDatabase = off.Database;
        var notTracked = await PlaceAsync(off, Line(off.Latte));
        await TicketAsync(off, notTracked, off.Cashier.Id);

        var quiet = await SeedAsync(alertsOn: false);
        await using var quietDatabase = quiet.Database;
        var tracked = await PlaceAsync(quiet, Line(quiet.Latte));
        await TicketAsync(quiet, tracked, quiet.Cashier.Id);

        off.Sent().ShouldBeEmpty();
        quiet.Sent().ShouldBeEmpty();
    }

    [SqlFact]
    public async Task TheKitchenStaffGetOnlyTheTicketAlert_NotAlsoThePriceAlertOfANewOrder()
    {
        var w = await SeedAsync();
        await using var _ = w.Database;
        var order = await PlaceAsync(w, Line(w.Latte));

        await using (var db = w.Database.CreateContext(Shop))
        {
            await Push(w, db).SendOrderCreatedAsync(order, 150m, w.Cashier.Id, CancellationToken.None);
        }

        // The manager also moves tickets, so the ticket alert replaces the order alert for them; the kitchen role never held orders.write.
        w.Sent().ShouldBeEmpty();
        await TicketAsync(w, order, w.Cashier.Id);
        w.SentTo(w.Manager).Select(s => s.Title).ShouldBe(["Kitchen ticket #" + order.OrderNumber]);
        w.SentTo(w.Kitchen).Select(s => s.Title).ShouldBe(["Kitchen ticket #" + order.OrderNumber]);
    }

    [SqlFact]
    public async Task WithTheBoardOff_ANewOrderStillRingsTheCashiersWithTheAmount_ButNeverTheKitchenRole()
    {
        var w = await SeedAsync(boardOn: false);
        await using var _ = w.Database;
        var order = await PlaceAsync(w, Line(w.Latte));

        await using (var db = w.Database.CreateContext(Shop))
        {
            await Push(w, db).SendOrderCreatedAsync(order, 150m, w.Cashier.Id, CancellationToken.None);
        }

        w.SentTo(w.Manager).Single().Body.ShouldContain("PHP 150.00");
        w.SentTo(w.Kitchen).ShouldBeEmpty();
        w.SentTo(w.Viewer).ShouldBeEmpty();
        w.SentTo(w.StockManager).ShouldBeEmpty();
    }

    [SqlFact]
    public async Task Ready_RingsTheCashiersOfTheBranch_NotTheKitchenThatTappedIt()
    {
        var w = await SeedAsync();
        await using var _ = w.Database;
        var order = await PlaceAsync(w, Line(w.Latte));

        await using (var db = w.Database.CreateContext(Shop))
        {
            await Push(w, db).SendOrderReadyAsync(order, w.Kitchen.Id, CancellationToken.None);
        }

        var ready = w.SentTo(w.Cashier).Single();
        ready.Title.ShouldBe($"Order #{order.OrderNumber} is ready");
        ready.Data["path"].ShouldBe($"/orders/details/{order.Id}");
        ready.Data["type"].ShouldBe(PushTypes.OrderReady);
        w.SentTo(w.Manager).Count.ShouldBe(1);
        w.SentTo(w.Kitchen).ShouldBeEmpty();
        w.SentTo(w.Viewer).ShouldBeEmpty();
    }

    [SqlFact]
    public async Task ChangedAddedAndStopMaking_PushOnlyWhenTheShopAsksForTicketChanges()
    {
        var quiet = await SeedAsync();
        await using var quietDatabase = quiet.Database;
        var first = await PlaceAsync(quiet, Line(quiet.Latte));
        await using (var db = quiet.Database.CreateContext(Shop))
        {
            var push = Push(quiet, db);
            await push.SendKitchenChangeAsync(first, KitchenChangeKind.Changed, "-1 Mocha", quiet.Cashier.Id, CancellationToken.None);
            await push.SendKitchenStopAsync(first, quiet.Cashier.Id, CancellationToken.None);
        }

        var loud = await SeedAsync(pushChanges: true);
        await using var loudDatabase = loud.Database;
        var second = await PlaceAsync(loud, Line(loud.Latte));
        await using (var db = loud.Database.CreateContext(Shop))
        {
            var push = Push(loud, db);
            await push.SendKitchenChangeAsync(second, KitchenChangeKind.Added, "+1 Mocha", loud.Cashier.Id, CancellationToken.None);
            await push.SendKitchenStopAsync(second, loud.Cashier.Id, CancellationToken.None);
        }

        quiet.Sent().ShouldBeEmpty();
        var titles = loud.SentTo(loud.Kitchen).Select(s => s.Title).ToList();
        titles.ShouldBe([$"Order #{second.OrderNumber}: items added", $"Stop making order #{second.OrderNumber}"]);
        loud.SentTo(loud.Kitchen)[0].Body.ShouldBe("+1 Mocha");
        loud.SentTo(loud.Kitchen)[1].Body.ShouldBe("Cancelled by Al");
        loud.SentTo(loud.Kitchen)[0].Data["tag"].ShouldBe($"kitchen-{second.Id}");
    }

    [SqlFact]
    public async Task AMutedKitchenGroup_StopsTheTicketAlertForThatPersonOnly()
    {
        var w = await SeedAsync();
        await using var _ = w.Database;
        await using (var db = w.Database.CreateContext())
        {
            db.UserNotificationMutes.Add(new UserNotificationMute { UserId = w.Kitchen.Id, GroupKey = NotificationGroups.Kitchen, TenantId = TenantDefaults.DefaultTenantId });
            await db.SaveChangesAsync();
        }

        var order = await PlaceAsync(w, Line(w.Latte));
        await TicketAsync(w, order, w.Cashier.Id);

        w.SentTo(w.Kitchen).ShouldBeEmpty();
        w.SentTo(w.Manager).Count.ShouldBe(1);
    }

    [SqlFact]
    public async Task AMutedGroup_KeepsTheBellRow_AndEveryPushedAlertLeavesOne()
    {
        var w = await SeedAsync();
        await using var _ = w.Database;
        await using (var db = w.Database.CreateContext())
        {
            db.UserNotificationMutes.Add(new UserNotificationMute { UserId = w.Kitchen.Id, GroupKey = NotificationGroups.Kitchen, TenantId = TenantDefaults.DefaultTenantId });
            await db.SaveChangesAsync();
        }

        var order = await PlaceAsync(w, Line(w.Latte));
        await TicketAsync(w, order, w.Cashier.Id);

        w.SentTo(w.Kitchen).ShouldBeEmpty();
        await using var read = w.Database.CreateContext();
        var rows = await read.Notifications.AsNoTracking().Where(n => n.SubjectId == order.Id && n.Kind == NotificationKinds.KitchenTicket).ToListAsync();
        rows.Select(r => r.UserId).ShouldBe([w.Kitchen.Id, w.Manager.Id], ignoreOrder: true);
        rows.ShouldAllBe(r => r.Path == "/kitchen" && r.ReadAt == null && !r.Body.Contains("PHP"));
    }

    [SqlFact]
    public async Task ARushOfTickets_BecomesOneSummaryAlert_AfterTheThirdWithinTenSeconds()
    {
        var w = await SeedAsync();
        await using var _ = w.Database;

        var orders = new List<Order>();
        for (var i = 0; i < 5; i++)
        {
            orders.Add(await PlaceAsync(w, Line(w.Latte)));
        }

        foreach (var order in orders)
        {
            await TicketAsync(w, order, w.Cashier.Id);
        }

        var titles = w.SentTo(w.Kitchen).Select(s => s.Title).ToList();
        titles.Take(3).ShouldAllBe(t => t.StartsWith("Kitchen ticket #"));
        titles[3].ShouldBe("4 new kitchen tickets");
        titles[4].ShouldBe("5 new kitchen tickets");
        w.SentTo(w.Kitchen)[3].Data["tag"].ShouldStartWith("kitchen-batch-");
    }

    [SqlFact]
    public async Task AMutedStockGroup_StopsTheDevicePush_ButNotASubscriptionReminder()
    {
        var w = await SeedAsync();
        await using var _ = w.Database;
        await using (var db = w.Database.CreateContext())
        {
            db.UserNotificationMutes.Add(new UserNotificationMute { UserId = w.StockManager.Id, GroupKey = NotificationGroups.Stock, TenantId = TenantDefaults.DefaultTenantId });
            await db.SaveChangesAsync();
        }

        await using var context = w.Database.CreateContext(Shop);
        var push = Push(w, context);
        await push.SendNotificationAsync([w.StockManager.Id], "Low stock", "Milk", null, NotificationKinds.StockAlert, null, CancellationToken.None);
        await push.SendNotificationAsync([w.StockManager.Id], "Subscription", "Ends soon", null, NotificationKinds.Subscription, null, CancellationToken.None);

        w.SentTo(w.StockManager).Select(s => s.Title).ShouldBe(["Subscription"]);
    }
}
