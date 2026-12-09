using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.SignalR;
using NSubstitute;
using WTF.Api.Common.Tenancy;
using WTF.Api.Features.Auth;
using WTF.Api.Features.Inventory;
using WTF.Api.Features.Notifications;
using WTF.Api.Features.Orders;
using WTF.Api.Hubs;
using WTF.Api.Services;
using WTF.Domain.Data;

namespace WTF.Tests.Infrastructure;

internal static class TestFakes
{
    public static ITenantFeatures Features { get; } = new UncachedTenantFeatures();

    public static IAuditService Audit() => Substitute.For<IAuditService>();

    public static ILoginThrottle Throttle(WTFDbContext db, TimeProvider? clock = null, IAuditService? audit = null, INotificationService? notifications = null) =>
        new LoginThrottle(db, clock ?? TimeProvider.System, TestRequest.None(), audit ?? Audit(), new NotificationAudience(db), notifications ?? Notifications(db));

    public static IStockAlertService Alerts(WTFDbContext db) => new StockAlertService(db, Notifications(db), Features);

    public static INotificationService Notifications(WTFDbContext db, IPushNotificationService? push = null) =>
        new NotificationService(db, push ?? Push(), Substitute.For<IHubContext<NotificationHub>>());

    public static IOrderStockService Stock(WTFDbContext db, ITenantFeatures? features = null) => new OrderStockService(db, Audit(), Alerts(db), features ?? Features);

    public static IPushNotificationService Push() => Substitute.For<IPushNotificationService>();

    public static IConversationNotifier Conversations() => Substitute.For<IConversationNotifier>();

    public static IHubContext<DashboardHub> Hub() => Substitute.For<IHubContext<DashboardHub>>();

    public static VoidOrderHandler VoidHandler(
        WTFDbContext db,
        IHttpContextAccessor accessor,
        IHubContext<DashboardHub> hub,
        IAuditService audit,
        IPushNotificationService push,
        IConversationNotifier conversations,
        IOrderStockService stock,
        IVoidApprovalGate? gate = null) =>
        new(accessor, new OrderVoider(db, accessor, hub, audit, push, conversations, stock), gate ?? ApprovalGate(db, accessor, audit));

    public static IVoidApprovalGate ApprovalGate(WTFDbContext db, IHttpContextAccessor accessor, IAuditService? audit = null, TimeProvider? clock = null) =>
        new VoidApprovalGate(db, accessor, Throttle(db, clock, audit), new NotificationAudience(db), audit ?? Audit(), clock ?? TimeProvider.System);

    public static CreateOrderHandler CreateOrderHandler(WTFDbContext db, IHttpContextAccessor accessor, IAuditService? audit = null) =>
        new(db, accessor, Hub(), audit ?? Audit(), Push(), Conversations(), Stock(db), TestFakes.Features);

    public static UpdateOrderHandler UpdateOrderHandler(WTFDbContext db, IHttpContextAccessor accessor, IAuditService? audit = null) =>
        new(db, accessor, Hub(), audit ?? Audit(), Push(), Conversations(), Stock(db), TestFakes.Features);
}

/// <summary>Reads the plan from the database every time, so a test that changes the plan sees it at once.</summary>
internal sealed class UncachedTenantFeatures : ITenantFeatures
{
    public Task<TenantPlan> GetAsync(WTFDbContext db, Guid tenantId, CancellationToken cancellationToken) =>
        TenantPlanLookup.LoadAsync(db, tenantId, cancellationToken);

    public void Forget()
    {
    }

    public void Forget(Guid tenantId)
    {
    }
}

internal sealed class CountingFeatures(IReadOnlySet<string> features) : ITenantFeatures
{
    public int Calls { get; private set; }

    public Task<TenantPlan> GetAsync(WTFDbContext db, Guid tenantId, CancellationToken cancellationToken)
    {
        Calls++;
        return Task.FromResult(new TenantPlan("Test", features));
    }

    public void Forget()
    {
    }

    public void Forget(Guid tenantId)
    {
    }
}
