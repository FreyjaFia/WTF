using Microsoft.EntityFrameworkCore;
using NSubstitute;
using WTF.Api.Common.Auth;
using WTF.Api.Features.Audit.Enums;
using WTF.Api.Features.Auth;
using WTF.Api.Features.Orders;
using WTF.Api.Features.Orders.Enums;
using WTF.Api.Services;
using WTF.Calculations.Orders;
using WTF.Domain.Data;
using WTF.Domain.Entities;
using WTF.Tests.Infrastructure;

namespace WTF.Tests.Database;

public class VoidApprovalDatabaseTests
{
    private const string ManagerPassword = "Mgr-pass-1";

    private sealed record World(
        SqlTestDatabase Database,
        User Cashier,
        User Manager,
        User Owner,
        FixedClock Clock,
        IAuditService Audit,
        IPushNotificationService Push,
        int ReasonId);

    private static async Task<World> SeedAsync(byte mode = VoidApprovalRules.ModeRefunds)
    {
        var database = await SqlTestDatabase.CreateAsync();
        var cashier = await SqlSeed.UserAsync(database, "ana.reyes", roleId: 2);
        var manager = await SqlSeed.UserAsync(database, "mara.santos", roleId: 1);
        var owner = await SqlSeed.UserAsync(database, "owner", roleId: 4);
        var reasonId = await SqlSeed.RefundReasonAsync(database);

        await using var db = database.CreateContext();
        foreach (var user in db.Users.Where(u => u.Id == manager.Id || u.Id == owner.Id).ToList())
        {
            user.PasswordHash = BCrypt.Net.BCrypt.HashPassword(ManagerPassword);
        }

        db.TenantSettings.Add(new TenantSetting
        {
            TenantId = WTF.Domain.Tenancy.TenantDefaults.DefaultTenantId,
            ShopName = "WTF",
            PrimaryColor = "#6f4e37",
            TimeZone = "Asia/Manila",
            CurrencySymbol = "PHP",
            CurrencyCode = "PHP",
            CurrencyDecimals = 2,
            VoidApprovalMode = mode,
            VoidRequestExpiryMinutes = 720
        });
        await db.SaveChangesAsync();

        return new World(
            database, cashier, manager, owner, new FixedClock(FixedClock.Today), Substitute.For<IAuditService>(),
            Substitute.For<IPushNotificationService>(), reasonId);
    }

    private static async Task<Guid> OrderAsync(World w, OrderStatusEnum status = OrderStatusEnum.Completed)
    {
        var product = await SqlSeed.ProductAsync(w.Database, w.Cashier.Id, "Latte" + Guid.NewGuid().ToString("N")[..4], 120m);
        var orderId = await DbOrderSeed.OrderAsync(w.Database, w.Cashier.Id, status);
        await DbOrderSeed.LineAsync(w.Database, orderId, product.Id, 2);
        return orderId;
    }

    private static string RoleOf(World w, Guid userId) =>
        userId == w.Owner.Id ? AppRoles.Owner : userId == w.Manager.Id ? AppRoles.Admin : AppRoles.Cashier;

    private static VoidOrderHandler Voider(World w, WTFDbContext db, User actor) =>
        TestFakes.VoidHandler(
            db,
            TestRequest.As(actor.Id, RoleOf(w, actor.Id)),
            TestFakes.Hub(),
            w.Audit,
            w.Push,
            TestFakes.Conversations(),
            TestFakes.Stock(db),
            TestFakes.ApprovalGate(db, TestRequest.As(actor.Id, RoleOf(w, actor.Id)), w.Audit, w.Clock));

    private static CreateVoidRequestHandler Create(World w, WTFDbContext db, User actor) =>
        new(db, TestRequest.As(actor.Id, RoleOf(w, actor.Id)), w.Audit, w.Push, TestFakes.Hub(), w.Clock);

    private static ApproveVoidRequestHandler Approve(World w, WTFDbContext db, User actor)
    {
        var accessor = TestRequest.As(actor.Id, RoleOf(w, actor.Id));
        var voider = new OrderVoider(db, accessor, TestFakes.Hub(), w.Audit, w.Push, TestFakes.Conversations(), TestFakes.Stock(db));
        return new ApproveVoidRequestHandler(db, accessor, voider, w.Audit, w.Push, w.Clock);
    }

    private static RejectVoidRequestHandler Reject(World w, WTFDbContext db, User actor) =>
        new(db, TestRequest.As(actor.Id, RoleOf(w, actor.Id)), w.Audit, w.Push, TestFakes.Hub(), w.Clock);

    private static CancelVoidRequestHandler Cancel(World w, WTFDbContext db, User actor) =>
        new(db, TestRequest.As(actor.Id, RoleOf(w, actor.Id)), w.Audit, TestFakes.Hub(), w.Clock);

    [SqlFact]
    public async Task ModeOff_ACashierRefundsWithoutAnyone()
    {
        var w = await SeedAsync(VoidApprovalRules.ModeOff);
        await using var _ = w.Database;
        var orderId = await OrderAsync(w);

        await using var db = w.Database.CreateContext();
        var dto = await Voider(w, db, w.Cashier).Handle(new VoidOrderCommand(orderId, null, null, w.ReasonId), CancellationToken.None);

        dto!.Status.ShouldBe(OrderStatusEnum.Refunded);
        (await db.OrderRefunds.SingleAsync()).ApprovalMode.ShouldBe(VoidApprovalRules.ApprovalNone);
    }

    [SqlFact]
    public async Task ModeRefunds_ACashierNeedsApprovalToRefund_ButNotToCancel()
    {
        var w = await SeedAsync();
        await using var _ = w.Database;
        var completed = await OrderAsync(w);
        var pending = await OrderAsync(w, OrderStatusEnum.Pending);

        await using var db = w.Database.CreateContext();
        var denied = await Should.ThrowAsync<VoidApprovalException>(() =>
            Voider(w, db, w.Cashier).Handle(new VoidOrderCommand(completed, null, null, w.ReasonId), CancellationToken.None));
        denied.Code.ShouldBe("approval_required");
        denied.StatusCode.ShouldBe(403);

        var cancelled = await Voider(w, db, w.Cashier).Handle(new VoidOrderCommand(pending, "changed mind"), CancellationToken.None);
        cancelled!.Status.ShouldBe(OrderStatusEnum.Cancelled);
    }

    [SqlFact]
    public async Task ModeRefundsAndCancels_ACashierNeedsApprovalToCancelToo()
    {
        var w = await SeedAsync(VoidApprovalRules.ModeRefundsAndCancels);
        await using var _ = w.Database;
        var pending = await OrderAsync(w, OrderStatusEnum.Pending);

        await using var db = w.Database.CreateContext();
        var denied = await Should.ThrowAsync<VoidApprovalException>(() =>
            Voider(w, db, w.Cashier).Handle(new VoidOrderCommand(pending, "changed mind"), CancellationToken.None));
        denied.Code.ShouldBe("approval_required");
    }

    [SqlFact]
    public async Task AnOwnerRefundsDirectly_AndTheRecordSaysSo()
    {
        var w = await SeedAsync();
        await using var _ = w.Database;
        var orderId = await OrderAsync(w);

        await using var db = w.Database.CreateContext();
        await Voider(w, db, w.Owner).Handle(new VoidOrderCommand(orderId, null, null, w.ReasonId), CancellationToken.None);

        var refund = await db.OrderRefunds.SingleAsync();
        refund.ApprovalMode.ShouldBe(VoidApprovalRules.ApprovalDirect);
        refund.ApprovedBy.ShouldBeNull();
    }

    [SqlFact]
    public async Task OnTheSpot_ARightPasswordLetsTheCashierRefund_AndTheRecordNamesTheManager()
    {
        var w = await SeedAsync();
        await using var _ = w.Database;
        var orderId = await OrderAsync(w);

        await using var db = w.Database.CreateContext();
        var dto = await Voider(w, db, w.Cashier).Handle(
            new VoidOrderCommand(orderId, null, null, w.ReasonId, new ManagerCredentials("mara.santos", ManagerPassword)),
            CancellationToken.None);

        dto!.Status.ShouldBe(OrderStatusEnum.Refunded);
        var refund = await db.OrderRefunds.SingleAsync();
        refund.ApprovalMode.ShouldBe(VoidApprovalRules.ApprovalOnTheSpot);
        refund.ApprovedBy.ShouldBe(w.Manager.Id);
        refund.RequestedBy.ShouldBe(w.Cashier.Id);
    }

    [SqlFact]
    public async Task OnTheSpot_AWrongPasswordIsRefusedWithTheGenericAnswer_AndNeverLogsThePassword()
    {
        var w = await SeedAsync();
        await using var _ = w.Database;
        var orderId = await OrderAsync(w);

        await using var db = w.Database.CreateContext();
        var denied = await Should.ThrowAsync<VoidApprovalException>(() =>
            Voider(w, db, w.Cashier).Handle(
                new VoidOrderCommand(orderId, null, null, w.ReasonId, new ManagerCredentials("mara.santos", "not-it")),
                CancellationToken.None));

        denied.Code.ShouldBe("approval_invalid");
        denied.Message.ShouldBe(VoidApprovalRules.ApprovalInvalidMessage);
        (await db.Orders.SingleAsync()).StatusId.ShouldBe((int)OrderStatusEnum.Completed);
        await w.Audit.Received(1).LogAsync(
            AuditAction.ManagerApprovalFailed,
            AuditEntityType.Order,
            orderId.ToString(),
            Arg.Any<object?>(),
            Arg.Is<object?>(v => !v!.ToString()!.Contains("not-it")),
            w.Cashier.Id,
            Arg.Any<CancellationToken>());
    }

    [SqlFact]
    public async Task OnTheSpot_FiveWrongPasswordsLockTheManager_EvenForTheRightOne()
    {
        var w = await SeedAsync();
        await using var _ = w.Database;
        var orderId = await OrderAsync(w);

        for (var i = 0; i < 5; i++)
        {
            await using var attempt = w.Database.CreateContext();
            await Should.ThrowAsync<Exception>(() =>
                Voider(w, attempt, w.Cashier).Handle(
                    new VoidOrderCommand(orderId, null, null, w.ReasonId, new ManagerCredentials("mara.santos", "wrong-" + i)),
                    CancellationToken.None));
        }

        await using var db = w.Database.CreateContext();
        await Should.ThrowAsync<LoginLockedException>(() =>
            Voider(w, db, w.Cashier).Handle(
                new VoidOrderCommand(orderId, null, null, w.ReasonId, new ManagerCredentials("mara.santos", ManagerPassword)),
                CancellationToken.None));
        (await db.Orders.SingleAsync()).StatusId.ShouldBe((int)OrderStatusEnum.Completed);
    }

    [SqlFact]
    public async Task OnTheSpot_ANameThatCannotApproveOrDoesNotExistGetsTheSameAnswer()
    {
        var w = await SeedAsync();
        await using var _ = w.Database;
        var orderId = await OrderAsync(w);
        var other = await SqlSeed.UserAsync(w.Database, "bea.cruz", roleId: 2);
        await using (var setup = w.Database.CreateContext())
        {
            (await setup.Users.SingleAsync(u => u.Id == other.Id)).PasswordHash = BCrypt.Net.BCrypt.HashPassword(ManagerPassword);
            await setup.SaveChangesAsync();
        }

        await using var db = w.Database.CreateContext();
        foreach (var typed in new[] { "bea.cruz", "nobody.here" })
        {
            var denied = await Should.ThrowAsync<VoidApprovalException>(() =>
                Voider(w, db, w.Cashier).Handle(
                    new VoidOrderCommand(orderId, null, null, w.ReasonId, new ManagerCredentials(typed, ManagerPassword)),
                    CancellationToken.None));
            denied.Message.ShouldBe(VoidApprovalRules.ApprovalInvalidMessage);
        }
    }

    [SqlFact]
    public async Task ARequest_IsSavedOnce_TellsTheApprovers_AndAskingAgainReturnsIt()
    {
        var w = await SeedAsync();
        await using var _ = w.Database;
        var orderId = await OrderAsync(w);

        await using var db = w.Database.CreateContext();
        var first = await Create(w, db, w.Cashier).Handle(new CreateVoidRequestCommand(orderId, w.ReasonId, "Spilled on the counter"), CancellationToken.None);
        await using var again = w.Database.CreateContext();
        var second = await Create(w, again, w.Cashier).Handle(new CreateVoidRequestCommand(orderId, w.ReasonId, "Spilled on the counter"), CancellationToken.None);

        first!.Status.ShouldBe(VoidApprovalRules.StatusOpen);
        first.Kind.ShouldBe(RefundRules.KindRefunded);
        first.OrderTotal.ShouldBe(240m);
        second!.Id.ShouldBe(first.Id);
        (await db.VoidRequests.CountAsync()).ShouldBe(1);
        await w.Push.Received(1).SendVoidRequestedAsync(
            Arg.Any<Order>(), Arg.Any<VoidRequest>(), Arg.Any<string>(), 240m, w.Cashier.Id, Arg.Any<CancellationToken>());
        await w.Audit.Received(1).LogAsync(
            AuditAction.OrderVoidRequested, AuditEntityType.VoidRequest, first.Id.ToString(), Arg.Any<object?>(), Arg.Any<object?>(), w.Cashier.Id, Arg.Any<CancellationToken>());
    }

    [SqlFact]
    public async Task ARequest_IsRefusedWhenNoApprovalIsNeeded()
    {
        var w = await SeedAsync(VoidApprovalRules.ModeOff);
        await using var _ = w.Database;
        var orderId = await OrderAsync(w);

        await using var db = w.Database.CreateContext();
        await Should.ThrowAsync<InvalidOperationException>(() =>
            Create(w, db, w.Cashier).Handle(new CreateVoidRequestCommand(orderId, w.ReasonId, null), CancellationToken.None));
    }

    [SqlFact]
    public async Task Approving_RunsTheRefund_AndTheRecordNamesBothPeople()
    {
        var w = await SeedAsync();
        await using var _ = w.Database;
        var orderId = await OrderAsync(w);
        await using var asking = w.Database.CreateContext();
        var request = await Create(w, asking, w.Cashier).Handle(new CreateVoidRequestCommand(orderId, w.ReasonId, "Wrong milk"), CancellationToken.None);

        await using var db = w.Database.CreateContext();
        var approved = await Approve(w, db, w.Manager).Handle(new ApproveVoidRequestCommand(request!.Id), CancellationToken.None);

        approved!.Status.ShouldBe(VoidApprovalRules.StatusApproved);
        approved.DecidedBy.ShouldBe(w.Manager.Id);
        await using var check = w.Database.CreateContext();
        (await check.Orders.SingleAsync()).StatusId.ShouldBe((int)OrderStatusEnum.Refunded);
        var refund = await check.OrderRefunds.SingleAsync();
        refund.ApprovalMode.ShouldBe(VoidApprovalRules.ApprovalRemote);
        refund.ApprovedBy.ShouldBe(w.Manager.Id);
        refund.RequestedBy.ShouldBe(w.Cashier.Id);
        refund.VoidRequestId.ShouldBe(request.Id);
    }

    [SqlFact]
    public async Task Approving_TwiceOrByTheAsker_IsRefused()
    {
        var w = await SeedAsync();
        await using var _ = w.Database;
        var orderId = await OrderAsync(w);
        await using var asking = w.Database.CreateContext();
        var request = await Create(w, asking, w.Cashier).Handle(new CreateVoidRequestCommand(orderId, w.ReasonId, "Wrong milk"), CancellationToken.None);

        await using (var own = w.Database.CreateContext())
        {
            await Should.ThrowAsync<InvalidOperationException>(() =>
                Approve(w, own, w.Cashier).Handle(new ApproveVoidRequestCommand(request!.Id), CancellationToken.None));
        }

        await using (var first = w.Database.CreateContext())
        {
            await Approve(w, first, w.Manager).Handle(new ApproveVoidRequestCommand(request!.Id), CancellationToken.None);
        }

        await using var second = w.Database.CreateContext();
        var closed = await Should.ThrowAsync<InvalidOperationException>(() =>
            Approve(w, second, w.Owner).Handle(new ApproveVoidRequestCommand(request!.Id), CancellationToken.None));
        closed.Message.ShouldBe(VoidApprovalRules.RequestClosedMessage);
    }

    [SqlFact]
    public async Task Rejecting_NeedsANote_ClosesTheRequest_AndTellsTheAsker()
    {
        var w = await SeedAsync();
        await using var _ = w.Database;
        var orderId = await OrderAsync(w);
        await using var asking = w.Database.CreateContext();
        var request = await Create(w, asking, w.Cashier).Handle(new CreateVoidRequestCommand(orderId, w.ReasonId, "Wrong milk"), CancellationToken.None);

        await using var db = w.Database.CreateContext();
        await Should.ThrowAsync<InvalidOperationException>(() =>
            Reject(w, db, w.Manager).Handle(new RejectVoidRequestCommand(request!.Id, "  "), CancellationToken.None));

        var rejected = await Reject(w, db, w.Manager).Handle(new RejectVoidRequestCommand(request.Id, "Customer already drank it"), CancellationToken.None);

        rejected!.Status.ShouldBe(VoidApprovalRules.StatusRejected);
        rejected.DecisionNote.ShouldBe("Customer already drank it");
        (await db.Orders.SingleAsync()).StatusId.ShouldBe((int)OrderStatusEnum.Completed);
        await w.Push.Received(1).SendVoidDecidedAsync(Arg.Any<Order>(), Arg.Is<VoidRequest>(r => r.Status == VoidApprovalRules.StatusRejected), Arg.Any<CancellationToken>());
    }

    [SqlFact]
    public async Task Cancelling_IsForTheAskerOrAnApprover_NotForAnotherCashier()
    {
        var w = await SeedAsync();
        await using var _ = w.Database;
        var orderId = await OrderAsync(w);
        var otherCashier = await SqlSeed.UserAsync(w.Database, "bea.cruz", roleId: 2);
        await using var asking = w.Database.CreateContext();
        var request = await Create(w, asking, w.Cashier).Handle(new CreateVoidRequestCommand(orderId, w.ReasonId, "Wrong milk"), CancellationToken.None);

        await using (var stranger = w.Database.CreateContext())
        {
            (await Cancel(w, stranger, otherCashier).Handle(new CancelVoidRequestCommand(request!.Id), CancellationToken.None)).ShouldBeNull();
        }

        await using var db = w.Database.CreateContext();
        var cancelled = await Cancel(w, db, w.Cashier).Handle(new CancelVoidRequestCommand(request!.Id), CancellationToken.None);

        cancelled!.Status.ShouldBe(VoidApprovalRules.StatusCancelled);
        await using var again = w.Database.CreateContext();
        var next = await Create(w, again, w.Cashier).Handle(new CreateVoidRequestCommand(orderId, w.ReasonId, "Wrong milk"), CancellationToken.None);
        next!.Id.ShouldNotBe(request.Id);
    }

    [SqlFact]
    public async Task ARequestForAnOrderThatChanged_BecomesStale_AndIsNotApproved()
    {
        var w = await SeedAsync();
        await using var _ = w.Database;
        var orderId = await OrderAsync(w);
        await using var asking = w.Database.CreateContext();
        var request = await Create(w, asking, w.Cashier).Handle(new CreateVoidRequestCommand(orderId, w.ReasonId, "Wrong milk"), CancellationToken.None);

        await using (var change = w.Database.CreateContext())
        {
            var order = await change.Orders.SingleAsync();
            order.UpdatedAt = DateTime.UtcNow.AddMinutes(1);
            await change.SaveChangesAsync();
        }

        await using var db = w.Database.CreateContext();
        var stale = await Should.ThrowAsync<InvalidOperationException>(() =>
            Approve(w, db, w.Manager).Handle(new ApproveVoidRequestCommand(request!.Id), CancellationToken.None));

        stale.Message.ShouldBe(VoidApprovalRules.OrderChangedMessage);
        await using var check = w.Database.CreateContext();
        (await check.VoidRequests.SingleAsync()).Status.ShouldBe(VoidApprovalRules.StatusStale);
        (await check.Orders.SingleAsync()).StatusId.ShouldBe((int)OrderStatusEnum.Completed);
        await w.Push.Received(1).SendVoidDecidedAsync(Arg.Any<Order>(), Arg.Is<VoidRequest>(r => r.Status == VoidApprovalRules.StatusStale), Arg.Any<CancellationToken>());
    }

    [SqlFact]
    public async Task ARequestPastItsExpiry_CannotBeApproved_AndShowsAsExpired()
    {
        var w = await SeedAsync();
        await using var _ = w.Database;
        var orderId = await OrderAsync(w);
        await using var asking = w.Database.CreateContext();
        var request = await Create(w, asking, w.Cashier).Handle(new CreateVoidRequestCommand(orderId, w.ReasonId, "Wrong milk"), CancellationToken.None);

        w.Clock.Utc = w.Clock.Utc.AddHours(13);

        await using var db = w.Database.CreateContext();
        var expired = await Should.ThrowAsync<InvalidOperationException>(() =>
            Approve(w, db, w.Manager).Handle(new ApproveVoidRequestCommand(request!.Id), CancellationToken.None));

        expired.Message.ShouldBe(VoidApprovalRules.RequestExpiredMessage);
        await using var check = w.Database.CreateContext();
        (await check.VoidRequests.SingleAsync()).Status.ShouldBe(VoidApprovalRules.StatusExpired);
    }

    [SqlFact]
    public async Task TheList_ShowsApproversEverythingAndOtherPeopleOnlyTheirOwn_AndCountsOpenOnes()
    {
        var w = await SeedAsync();
        await using var _ = w.Database;
        var first = await OrderAsync(w);
        var second = await OrderAsync(w);
        var otherCashier = await SqlSeed.UserAsync(w.Database, "bea.cruz", roleId: 2);
        await using (var a = w.Database.CreateContext())
        {
            await Create(w, a, w.Cashier).Handle(new CreateVoidRequestCommand(first, w.ReasonId, "Wrong milk"), CancellationToken.None);
        }

        await using (var b = w.Database.CreateContext())
        {
            await Create(w, b, otherCashier).Handle(new CreateVoidRequestCommand(second, w.ReasonId, "Duplicate"), CancellationToken.None);
        }

        await using var db = w.Database.CreateContext();
        var asManager = await new GetVoidRequestsHandler(db, TestRequest.As(w.Manager.Id, AppRoles.Admin), w.Clock)
            .Handle(new GetVoidRequestsQuery(), CancellationToken.None);
        var asCashier = await new GetVoidRequestsHandler(db, TestRequest.As(w.Cashier.Id, AppRoles.Cashier), w.Clock)
            .Handle(new GetVoidRequestsQuery(Status: VoidApprovalRules.StatusOpen), CancellationToken.None);
        var count = await new GetVoidRequestCountHandler(db, TestRequest.As(w.Manager.Id, AppRoles.Admin), w.Clock)
            .Handle(new GetVoidRequestCountQuery(), CancellationToken.None);

        asManager.TotalCount.ShouldBe(2);
        asManager.Items.Select(r => r.RequestedByName).ShouldBe(["Al Em", "Al Em"]);
        asCashier.TotalCount.ShouldBe(1);
        asCashier.Items.Single().RequestedBy.ShouldBe(w.Cashier.Id);
        count.Count.ShouldBe(2);
    }
}
