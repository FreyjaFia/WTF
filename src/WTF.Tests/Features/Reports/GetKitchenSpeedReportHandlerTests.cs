using WTF.Api.Features.Orders.Enums;
using WTF.Api.Features.Reports;
using WTF.Domain.Entities;
using WTF.Domain.Tenancy;
using WTF.Tests.Infrastructure;
using static WTF.Tests.Features.Reports.SalesSeed;

namespace WTF.Tests.Features.Reports;

public class GetKitchenSpeedReportHandlerTests
{
    private readonly string _dbName = TestDb.NewName();

    private GetKitchenSpeedReportHandler Handler(string? timeZone = "Asia/Manila") =>
        new(TestDb.Create(_dbName), TestRequest.As(Guid.NewGuid(), timeZone: timeZone));

    private static GetKitchenSpeedReportQuery Query(string? groupBy = null, OrderSourceEnum? source = null) =>
        new() { FromDate = new DateTime(2026, 3, 10), ToDate = new DateTime(2026, 3, 11), GroupBy = groupBy, Source = source };

    private async Task SeedAsync(int? targetMinutes = null)
    {
        await using var db = TestDb.Create(_dbName);
        Basics(db);
        if (targetMinutes is { } target)
        {
            db.TenantSettings.Add(new TenantSetting
            {
                TenantId = TenantDefaults.DefaultTenantId,
                ShopName = "Shop",
                PrimaryColor = "#6f4e37",
                TimeZone = "Asia/Manila",
                CurrencySymbol = "P",
                CurrencyCode = "PHP",
                CurrencyDecimals = 2,
                KitchenTargetMinutes = target,
            });
        }

        // 8:00 and 8:30 on March 10 in Manila, 14:00 the same day, then 9:00 on March 11
        Kitchen(db, Utc(2026, 3, 10, 0, 0), 2, 8, 10);
        Kitchen(db, Utc(2026, 3, 10, 0, 30), 4, 16, 18);
        Kitchen(db, Utc(2026, 3, 10, 6, 0), 1, 5, null);
        Kitchen(db, Utc(2026, 3, 11, 1, 0), 3, 9, 11);
        // Not counted: never Ready, cancelled, waiting for approval, and outside the dates
        Kitchen(db, Utc(2026, 3, 10, 2, 0), 2, null, null);
        Kitchen(db, Utc(2026, 3, 10, 2, 0), 2, 6, 7, Cancelled);
        Kitchen(db, Utc(2026, 3, 10, 2, 0), 2, 6, 7, 5);
        Kitchen(db, Utc(2026, 3, 20, 2, 0), 2, 6, 7);
        await db.SaveChangesAsync();
    }

    private static void Kitchen(
        WTF.Domain.Data.WTFDbContext db, DateTime taken, int? started, int? ready, int? served, int status = Completed)
    {
        var order = Order(db, taken, status);
        order.KitchenStartedAt = started is { } s ? taken.AddMinutes(s) : null;
        order.ReadyAt = ready is { } r ? taken.AddMinutes(r) : null;
        order.KitchenServedAt = served is { } v ? taken.AddMinutes(v) : null;
    }

    [Fact]
    public async Task Handle_NoOrders_ReturnsEmptyList()
    {
        var rows = await Handler().Handle(Query(), default);

        rows.ShouldBeEmpty();
    }

    [Fact]
    public async Task Handle_ByDay_GroupsOnTheShopsLocalDayAndSkipsOrdersThatWereNeverReady()
    {
        await SeedAsync();

        var rows = await Handler().Handle(Query(), default);

        rows.Count.ShouldBe(2);
        rows[0].GroupKey.ShouldBe("2026-03-10");
        rows[0].OrderCount.ShouldBe(3);
        rows[0].AverageWaitMinutes.ShouldNotBeNull().ShouldBe(7d / 3, 0.0001);
        rows[0].AverageMakingMinutes.ShouldNotBeNull().ShouldBe(22d / 3, 0.0001);
        rows[0].AveragePickupMinutes.ShouldBe(2d);
        rows[0].PickupCount.ShouldBe(2);
        rows[0].AverageTotalMinutes.ShouldNotBeNull().ShouldBe(29d / 3, 0.0001);
        rows[0].OverTargetCount.ShouldBe(1);
        rows[0].OverTargetPercent.ShouldBe(33.33m);
        rows[1].GroupKey.ShouldBe("2026-03-11");
        rows[1].OrderCount.ShouldBe(1);
        rows[1].OverTargetCount.ShouldBe(0);
    }

    [Fact]
    public async Task Handle_TheTargetComesFromTheShopSetting()
    {
        await SeedAsync(targetMinutes: 5);

        var rows = await Handler().Handle(Query(), default);

        rows[0].OverTargetCount.ShouldBe(2);
        rows[0].OverTargetPercent.ShouldBe(66.67m);
        rows[1].OverTargetCount.ShouldBe(1);
    }

    [Fact]
    public async Task Handle_ByHour_UsesTheLocalHourAndOnlyHoursWithOrders()
    {
        await SeedAsync();

        var rows = await Handler().Handle(Query("hour"), default);

        rows.Select(r => r.GroupKey).ShouldBe(["08", "09", "14"]);
        rows[0].Label.ShouldBe("8:00 AM");
        rows[0].OrderCount.ShouldBe(2);
        rows[2].Label.ShouldBe("2:00 PM");
    }

    [Fact]
    public async Task Handle_Slowest_ListsOrdersFromSlowestFirst()
    {
        await SeedAsync();

        var rows = await Handler().Handle(Query("slowest"), default);

        rows.Count.ShouldBe(4);
        rows.Select(r => r.AverageTotalMinutes).ShouldBe([16d, 9d, 8d, 5d]);
        rows[0].OrderedAt.ShouldNotBeNull();
        rows[0].OrderCount.ShouldBe(1);
        rows[0].OverTargetPercent.ShouldBe(100m);
    }

    [Fact]
    public async Task Handle_UnknownGroupBy_Throws()
    {
        await Should.ThrowAsync<InvalidOperationException>(() => Handler().Handle(Query("staff"), default));
    }
}
