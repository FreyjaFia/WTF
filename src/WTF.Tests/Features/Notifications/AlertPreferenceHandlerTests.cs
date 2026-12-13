using WTF.Api.Common.Auth;
using WTF.Api.Features.Notifications;
using WTF.Tests.Infrastructure;

namespace WTF.Tests.Features.Notifications;

public class AlertPreferenceHandlerTests
{
    private readonly string _db = TestDb.NewName();
    private readonly Guid _userId = Guid.NewGuid();

    private GetAlertGroupsHandler Get(string role) => new(TestDb.Create(_db), TestRequest.As(_userId, role));

    private SetAlertGroupMutedHandler Set(string role) => new(TestDb.Create(_db), TestRequest.As(_userId, role));

    [Fact]
    public async Task ACashier_SeesOrdersChatAndKitchenGroups_ButNeverStockOrBilling()
    {
        var groups = await Get(AppRoles.Cashier).Handle(new GetAlertGroupsQuery(), CancellationToken.None);

        groups.Select(g => g.Key).ShouldBe([NotificationGroups.Orders, NotificationGroups.Chat, NotificationGroups.Kitchen, NotificationGroups.Approvals]);
    }

    [Fact]
    public async Task TheKitchenRole_SeesOnlyTheKitchenGroup()
    {
        var groups = await Get(AppRoles.Kitchen).Handle(new GetAlertGroupsQuery(), CancellationToken.None);

        groups.Select(g => g.Key).ShouldBe([NotificationGroups.Kitchen]);
    }

    [Fact]
    public async Task AStockManager_SeesStock_AndAnOwner_SeesEverythingWithBillingAndHeldOrdersAlwaysOn()
    {
        (await Get(AppRoles.StockManager).Handle(new GetAlertGroupsQuery(), CancellationToken.None))
            .Select(g => g.Key).ShouldBe([NotificationGroups.Stock, NotificationGroups.Transfers]);

        var owner = await Get(AppRoles.Owner).Handle(new GetAlertGroupsQuery(), CancellationToken.None);
        owner.Select(g => g.Key).ShouldBe(
            [NotificationGroups.Orders, NotificationGroups.Chat, NotificationGroups.Kitchen, NotificationGroups.Stock, NotificationGroups.Transfers, NotificationGroups.Subscription, NotificationGroups.HeldOrders, NotificationGroups.Security, NotificationGroups.Approvals]);
        owner.Where(g => !g.CanMute).Select(g => g.Key).ShouldBe([NotificationGroups.Subscription, NotificationGroups.HeldOrders, NotificationGroups.Security, NotificationGroups.Approvals]);
    }

    [Fact]
    public async Task AViewer_SeesOnlyTheStockGroup_AndAnItemManagerNone()
    {
        (await Get(AppRoles.AdminViewer).Handle(new GetAlertGroupsQuery(), CancellationToken.None))
            .Select(g => g.Key).ShouldBe([NotificationGroups.Stock, NotificationGroups.Transfers]);
        (await Get(AppRoles.ItemManager).Handle(new GetAlertGroupsQuery(), CancellationToken.None)).ShouldBeEmpty();
    }

    [Fact]
    public async Task Muting_IsSavedPerPerson_AndUnmutingRemovesIt()
    {
        var muted = await Set(AppRoles.Cashier).Handle(new SetAlertGroupMutedCommand(NotificationGroups.Orders, true), CancellationToken.None);
        muted.Single(g => g.Key == NotificationGroups.Orders).Muted.ShouldBeTrue();
        muted.Single(g => g.Key == NotificationGroups.Chat).Muted.ShouldBeFalse();

        await Set(AppRoles.Cashier).Handle(new SetAlertGroupMutedCommand(NotificationGroups.Orders, true), CancellationToken.None);
        using (var db = TestDb.Create(_db))
        {
            db.UserNotificationMutes.Count(m => m.UserId == _userId).ShouldBe(1);
        }

        var back = await Set(AppRoles.Cashier).Handle(new SetAlertGroupMutedCommand(NotificationGroups.Orders, false), CancellationToken.None);
        back.Single(g => g.Key == NotificationGroups.Orders).Muted.ShouldBeFalse();
        using var after = TestDb.Create(_db);
        after.UserNotificationMutes.ShouldBeEmpty();
    }

    [Fact]
    public async Task AGroupThePersonCannotReceive_OrCannotBeMuted_IsRefused()
    {
        await Should.ThrowAsync<InvalidOperationException>(() =>
            Set(AppRoles.Cashier).Handle(new SetAlertGroupMutedCommand(NotificationGroups.Stock, true), CancellationToken.None));
        await Should.ThrowAsync<InvalidOperationException>(() =>
            Set(AppRoles.Owner).Handle(new SetAlertGroupMutedCommand(NotificationGroups.Subscription, true), CancellationToken.None));
        await Should.ThrowAsync<InvalidOperationException>(() =>
            Set(AppRoles.Owner).Handle(new SetAlertGroupMutedCommand("nonsense", true), CancellationToken.None));
    }
}
