using Microsoft.AspNetCore.SignalR;
using Microsoft.EntityFrameworkCore;
using WTF.Api.Common.Auth.Permissions;
using WTF.Api.Common.Tenancy;
using WTF.Api.Features.Kitchen;
using WTF.Api.Features.Notifications;
using WTF.Api.Features.Orders;
using WTF.Api.Features.Orders.Enums;
using WTF.Api.Hubs;
using WTF.Calculations.Kitchen;
using WTF.Calculations.Orders;
using WTF.Calculations.Subscriptions;
using WTF.Domain.Data;
using WTF.Domain.Entities;

namespace WTF.Api.Services;

public interface IPushNotificationService
{
    Task SendOrderCreatedAsync(
        Order order,
        decimal totalAmount,
        Guid actorUserId,
        CancellationToken cancellationToken);

    /// <summary>
    /// A customer placed an order through their ordering link. It goes to every active staff member (the order is owned
    /// by the system user, so nobody is excluded as the actor) and opens the orders list, where it waits for approval.
    /// </summary>
    Task SendLinkOrderCreatedAsync(
        Order order,
        decimal totalAmount,
        string? customerName,
        FulfillmentTypeEnum? fulfillment,
        CancellationToken cancellationToken);

    /// <summary>
    /// A customer wrote in an order's chat. It goes to the same staff as a new online order (never viewers, who cannot
    /// reply) and opens that order with its chat open.
    /// </summary>
    Task SendOrderMessageAsync(
        Order order,
        string? customerName,
        string preview,
        CancellationToken cancellationToken);

    Task SendOrderStatusChangedAsync(
        Order order,
        decimal totalAmount,
        OrderStatusEnum newStatus,
        Guid actorUserId,
        CancellationToken cancellationToken,
        bool isOverride = false);

    /// <summary>A ticket reached the kitchen board. Goes to the people of the branch who can move tickets, never to the actor, and never with a price.</summary>
    Task SendKitchenTicketAsync(Order order, Guid actorUserId, CancellationToken cancellationToken);

    /// <summary>An edit changed or added to a ticket the kitchen already had. Only pushed when the shop asked for ticket changes; the board shows it live either way.</summary>
    Task SendKitchenChangeAsync(Order order, KitchenChangeKind kind, string? note, Guid actorUserId, CancellationToken cancellationToken);

    /// <summary>A started ticket was cancelled or refunded (the red "stop making" card). Same rules as a changed ticket.</summary>
    Task SendKitchenStopAsync(Order order, Guid actorUserId, CancellationToken cancellationToken);

    /// <summary>The kitchen finished an order. Goes to the people of the branch who take orders (the cashier who made it among them), not to the kitchen.</summary>
    Task SendOrderReadyAsync(Order order, Guid actorUserId, CancellationToken cancellationToken);

    /// <summary>A cashier asked for a manager's approval to cancel or refund an order. Goes to the people of the branch who can approve, never to the asker.</summary>
    Task SendVoidRequestedAsync(Order order, VoidRequest request, string requesterName, decimal totalAmount, Guid actorUserId, CancellationToken cancellationToken);

    /// <summary>A request was not approved, ran out of time or went stale. Goes to the person who asked.</summary>
    Task SendVoidDecidedAsync(Order order, VoidRequest request, CancellationToken cancellationToken);

    /// <summary>Any kind of notification (see Features/Notifications). It goes to the named people only and opens <c>path</c>.</summary>
    Task SendNotificationAsync(
        IReadOnlyCollection<Guid> userIds,
        string title,
        string body,
        string? path,
        string kind,
        Guid? subjectId,
        CancellationToken cancellationToken,
        Guid? branchId = null);
}

/// <summary>Values of the <c>type</c> field in push data, so the app can route each kind of notification.</summary>
public static class PushTypes
{
    public const string OnlineOrder = "online-order";
    public const string OrderMessage = "order-message";
    public const string Notification = "notification";
    public const string KitchenOrder = "kitchen-order";
    public const string KitchenChange = "kitchen-change";
    public const string KitchenStop = "kitchen-stop";
    public const string OrderReady = "order-ready";
}

public sealed class PushNotificationService(
    WTFDbContext db,
    IFcmPushClient fcmClient,
    IHuaweiPushClient huaweiClient,
    INotificationAudience audience,
    KitchenTicketBursts bursts,
    IHubContext<NotificationHub> hub,
    ILogger<PushNotificationService> logger) : IPushNotificationService
{
    private const string PlatformHuawei = "huawei";
    private const int RetentionDays = 14;

    public async Task SendOrderCreatedAsync(
        Order order,
        decimal totalAmount,
        Guid actorUserId,
        CancellationToken cancellationToken)
    {
        var label = await OrderLabelLookup.LabelAsync(db, order, cancellationToken);
        var data = new Dictionary<string, string>
        {
            ["orderId"] = order.Id.ToString(),
            ["orderNumber"] = order.OrderNumber.ToString(),
            ["branchId"] = order.BranchId.ToString(),
            ["path"] = order.StatusId == (int)OrderStatusEnum.Pending ? $"/orders/editor/{order.Id}" : $"/orders/details/{order.Id}"
        };

        await SendToAudienceAsync(
            Request(order, "orders.write", NotificationGroups.Orders, actorUserId),
            priced => (OrderAlertRules.CreatedTitle(order.StatusId == (int)OrderStatusEnum.Completed), OrderAlertRules.OrderBody(label, totalAmount, priced)),
            data,
            $"order {order.Id}",
            cancellationToken,
            skipKitchenStaff: order.KitchenStatus is not null,
            bell: new BellRow(NotificationKinds.OrderCreated, order.Id));
    }

    public async Task SendLinkOrderCreatedAsync(
        Order order,
        decimal totalAmount,
        string? customerName,
        FulfillmentTypeEnum? fulfillment,
        CancellationToken cancellationToken)
    {
        var label = await OrderLabelLookup.LabelAsync(db, order, cancellationToken);
        var data = new Dictionary<string, string>
        {
            ["orderId"] = order.Id.ToString(),
            ["orderNumber"] = order.OrderNumber.ToString(),
            ["branchId"] = order.BranchId.ToString(),
            ["type"] = PushTypes.OnlineOrder,
            ["path"] = "/orders/list"
        };

        var plain = OrderAlertRules.OnlineOrderBody(label, customerName, fulfillment?.ToString(), totalAmount, false);
        var priced = OrderAlertRules.OnlineOrderBody(label, customerName, fulfillment?.ToString(), totalAmount, true);

        await SendToAudienceAsync(
            Request(order, "orders.write", NotificationGroups.Orders, null),
            seesPrices => (OrderAlertRules.OnlineOrderTitle, seesPrices ? priced : plain),
            data,
            $"order {order.Id}",
            cancellationToken,
            bell: new BellRow(NotificationKinds.OnlineOrder, order.Id));
    }

    public async Task SendOrderMessageAsync(
        Order order,
        string? customerName,
        string preview,
        CancellationToken cancellationToken)
    {
        var label = await OrderLabelLookup.LabelAsync(db, order, cancellationToken);
        // Only an accepted, unpaid order opens in the editor; every other order (waiting, paid, cancelled) has its details page.
        var screen = order.StatusId == (int)OrderStatusEnum.Pending ? "editor" : "details";
        var data = new Dictionary<string, string>
        {
            ["orderId"] = order.Id.ToString(),
            ["orderNumber"] = order.OrderNumber.ToString(),
            ["branchId"] = order.BranchId.ToString(),
            ["type"] = PushTypes.OrderMessage,
            ["path"] = $"/orders/{screen}/{order.Id}?chat=open",
            ["chat"] = "open"
        };

        await SendToAudienceAsync(
            Request(order, "chat.write", NotificationGroups.Chat, null),
            _ => (OrderAlertRules.MessageTitle(label), OrderAlertRules.MessageBody(customerName, preview)),
            data,
            $"order {order.Id}",
            cancellationToken,
            bell: new BellRow(NotificationKinds.OrderMessage, order.Id));
    }

    public async Task SendOrderStatusChangedAsync(
        Order order,
        decimal totalAmount,
        OrderStatusEnum newStatus,
        Guid actorUserId,
        CancellationToken cancellationToken,
        bool isOverride = false)
    {
        var label = await OrderLabelLookup.LabelAsync(db, order, cancellationToken);
        var statusLabel = isOverride
            ? "overridden"
            : newStatus switch
            {
                OrderStatusEnum.Completed => "completed",
                OrderStatusEnum.Cancelled => "cancelled",
                OrderStatusEnum.Refunded => "refunded",
                _ => "updated"
            };

        var data = new Dictionary<string, string>
        {
            ["orderId"] = order.Id.ToString(),
            ["orderNumber"] = order.OrderNumber.ToString(),
            ["branchId"] = order.BranchId.ToString(),
            ["status"] = newStatus.ToString(),
            ["path"] = $"/orders/details/{order.Id}"
        };

        await SendToAudienceAsync(
            Request(order, "orders.write", NotificationGroups.Orders, actorUserId),
            priced => (OrderAlertRules.StatusTitle(statusLabel), OrderAlertRules.OrderBody(label, totalAmount, priced)),
            data,
            $"order {order.Id}",
            cancellationToken,
            bell: new BellRow(NotificationKinds.OrderStatus, order.Id));
    }

    public async Task SendVoidRequestedAsync(
        Order order,
        VoidRequest request,
        string requesterName,
        decimal totalAmount,
        Guid actorUserId,
        CancellationToken cancellationToken)
    {
        try
        {
            var label = await OrderLabelLookup.LabelAsync(db, order, cancellationToken);
            var data = new Dictionary<string, string>
            {
                ["orderId"] = order.Id.ToString(),
                ["orderNumber"] = order.OrderNumber.ToString(),
                ["branchId"] = order.BranchId.ToString(),
                ["requestId"] = request.Id.ToString(),
                ["path"] = $"/orders/attention/void-requests?request={request.Id}"
            };

            await SendToAudienceAsync(
                Request(order, PermissionKeys.OrdersVoidApprove, NotificationGroups.Approvals, actorUserId),
                priced => (
                    VoidAlertRules.RequestedTitle(request.Kind),
                    VoidAlertRules.RequestedBody(requesterName, label, totalAmount, request.ReasonName, priced)),
                data,
                $"void request {request.Id}",
                cancellationToken,
                bell: new BellRow(NotificationKinds.VoidRequested, order.Id, Severity: NotificationSeverity.Warning));
        }
        catch (Exception ex)
        {
            logger.LogWarning(ex, "Failed to send the void request push for order {OrderId}.", order.Id);
        }
    }

    public async Task SendVoidDecidedAsync(Order order, VoidRequest request, CancellationToken cancellationToken)
    {
        try
        {
            var label = await OrderLabelLookup.LabelAsync(db, order, cancellationToken);
            var data = new Dictionary<string, string>
            {
                ["orderId"] = order.Id.ToString(),
                ["orderNumber"] = order.OrderNumber.ToString(),
                ["branchId"] = order.BranchId.ToString(),
                ["requestId"] = request.Id.ToString(),
                ["path"] = $"/orders/details/{order.Id}"
            };

            await SendToAudienceAsync(
                new AudienceRequest("orders.write", order.BranchId, null, [request.RequestedBy], NotificationGroups.Approvals),
                _ => (
                    VoidAlertRules.DecidedTitle(request.Kind, request.Status),
                    VoidAlertRules.DecidedBody(request.Kind, request.Status, label, request.DecisionNote)),
                data,
                $"void decided {request.Id}",
                cancellationToken,
                bell: new BellRow(NotificationKinds.VoidDecided, order.Id, Severity: NotificationSeverity.Warning));
        }
        catch (Exception ex)
        {
            logger.LogWarning(ex, "Failed to send the void decision push for order {OrderId}.", order.Id);
        }
    }

    public async Task SendNotificationAsync(
        IReadOnlyCollection<Guid> userIds,
        string title,
        string body,
        string? path,
        string kind,
        Guid? subjectId,
        CancellationToken cancellationToken,
        Guid? branchId = null)
    {
        if (userIds.Count == 0 || (!fcmClient.IsConfigured && !huaweiClient.IsConfigured))
        {
            return;
        }

        // A muted group stops the device push only; the saved row in the bell list stays.
        var recipients = userIds.ToList();
        if (NotificationGroups.ForKind(kind) is { } group)
        {
            var muted = await audience.MutedAsync(recipients, group, cancellationToken);
            recipients = [.. recipients.Where(id => !muted.Contains(id))];
            if (recipients.Count == 0)
            {
                return;
            }
        }

        var tokens = await TokensAsync(recipients, cancellationToken);

        var data = new Dictionary<string, string>
        {
            ["type"] = PushTypes.Notification,
            ["kind"] = kind,
            ["path"] = path ?? "/notifications"
        };
        if (subjectId is not null)
        {
            data["subjectId"] = subjectId.Value.ToString();
        }

        if (branchId is not null)
        {
            data["branchId"] = branchId.Value.ToString();
        }

        await DeliverAsync(tokens, title, body, data, $"{kind} notification", cancellationToken);
    }

    public async Task SendKitchenTicketAsync(Order order, Guid actorUserId, CancellationToken cancellationToken)
    {
        try
        {
            var alerts = await KitchenAlertsAsync(order, cancellationToken);
            if (!alerts.On)
            {
                return;
            }

            var label = await OrderLabelLookup.LabelAsync(db, order, cancellationToken);
            var recent = bursts.Record(order.TenantId, order.BranchId);
            var data = KitchenData(order, PushTypes.KitchenOrder);

            string title;
            string body;
            string ticketTitle;
            string ticketBody;
            var items = await db.OrderItems
                .AsNoTracking()
                .Include(i => i.Product)
                .Where(i => i.OrderId == order.Id)
                .OrderBy(i => i.SortOrder)
                .ThenBy(i => i.Id)
                .ToListAsync(cancellationToken);
            ticketTitle = KitchenAlertRules.TicketTitle(label);
            ticketBody = KitchenAlertRules.TicketBody(KitchenLineKeys.FromOrderItems(items));
            if (KitchenAlertRules.IsBurst(recent))
            {
                // A backlog (an offline sync, a rush): one summary per branch replaces the single banners on the device.
                title = KitchenAlertRules.BurstTitle(recent);
                body = KitchenAlertRules.BurstBody;
                data["tag"] = $"kitchen-batch-{order.BranchId}";
            }
            else
            {
                title = ticketTitle;
                body = ticketBody;
            }

            await SendToAudienceAsync(
                Request(order, "kitchen.update", NotificationGroups.Kitchen, actorUserId),
                _ => (title, body),
                data,
                $"kitchen ticket {order.Id}",
                cancellationToken,
                bell: new BellRow(NotificationKinds.KitchenTicket, order.Id, _ => (ticketTitle, ticketBody)));
        }
        catch (Exception ex)
        {
            logger.LogWarning(ex, "Failed to send the kitchen ticket push for order {OrderId}.", order.Id);
        }
    }

    public async Task SendKitchenChangeAsync(
        Order order, KitchenChangeKind kind, string? note, Guid actorUserId, CancellationToken cancellationToken)
    {
        try
        {
            var alerts = await KitchenAlertsAsync(order, cancellationToken);
            if (!alerts.On || !alerts.PushChanges || kind == KitchenChangeKind.None)
            {
                return;
            }

            var label = await OrderLabelLookup.LabelAsync(db, order, cancellationToken);
            var title = kind == KitchenChangeKind.Added ? KitchenAlertRules.AddedTitle(label) : KitchenAlertRules.ChangedTitle(label);
            var body = string.IsNullOrWhiteSpace(note) ? "Open the kitchen board." : note;

            await SendToAudienceAsync(
                Request(order, "kitchen.update", NotificationGroups.Kitchen, actorUserId),
                _ => (title, body),
                KitchenData(order, PushTypes.KitchenChange),
                $"kitchen change {order.Id}",
                cancellationToken,
                bell: new BellRow(NotificationKinds.KitchenChange, order.Id));
        }
        catch (Exception ex)
        {
            logger.LogWarning(ex, "Failed to send the kitchen change push for order {OrderId}.", order.Id);
        }
    }

    public async Task SendKitchenStopAsync(Order order, Guid actorUserId, CancellationToken cancellationToken)
    {
        try
        {
            var alerts = await KitchenAlertsAsync(order, cancellationToken);
            if (!alerts.On || !alerts.PushChanges)
            {
                return;
            }

            var label = await OrderLabelLookup.LabelAsync(db, order, cancellationToken);
            var actorName = await db.Users
                .AsNoTracking()
                .Where(u => u.Id == actorUserId)
                .Select(u => u.FirstName)
                .FirstOrDefaultAsync(cancellationToken);

            await SendToAudienceAsync(
                Request(order, "kitchen.update", NotificationGroups.Kitchen, actorUserId),
                _ => (KitchenAlertRules.StopTitle(label), KitchenAlertRules.StopBody(KitchenAlertRules.FirstName(actorName))),
                KitchenData(order, PushTypes.KitchenStop),
                $"kitchen stop {order.Id}",
                cancellationToken,
                bell: new BellRow(NotificationKinds.KitchenStop, order.Id, Severity: NotificationSeverity.Warning));
        }
        catch (Exception ex)
        {
            logger.LogWarning(ex, "Failed to send the stop making push for order {OrderId}.", order.Id);
        }
    }

    public async Task SendOrderReadyAsync(Order order, Guid actorUserId, CancellationToken cancellationToken)
    {
        try
        {
            var alerts = await KitchenAlertsAsync(order, cancellationToken);
            if (!alerts.On)
            {
                return;
            }

            var label = await OrderLabelLookup.LabelAsync(db, order, cancellationToken);
            var customerName = order.CustomerId is { } customerId
                ? await db.Customers.AsNoTracking().Where(c => c.Id == customerId).Select(c => c.FirstName).FirstOrDefaultAsync(cancellationToken)
                : null;
            var data = new Dictionary<string, string>
            {
                ["orderId"] = order.Id.ToString(),
                ["orderNumber"] = order.OrderNumber.ToString(),
                ["branchId"] = order.BranchId.ToString(),
                ["type"] = PushTypes.OrderReady,
                ["path"] = $"/orders/details/{order.Id}",
                ["tag"] = $"ready-{order.Id}"
            };

            await SendToAudienceAsync(
                Request(order, "orders.write", NotificationGroups.Orders, actorUserId),
                _ => (KitchenAlertRules.ReadyTitle(label), KitchenAlertRules.ReadyBody(KitchenAlertRules.FirstName(customerName), label)),
                data,
                $"order ready {order.Id}",
                cancellationToken,
                bell: new BellRow(NotificationKinds.OrderReady, order.Id));
        }
        catch (Exception ex)
        {
            logger.LogWarning(ex, "Failed to send the order ready push for order {OrderId}.", order.Id);
        }
    }

    private static AudienceRequest Request(Order order, string permission, string group, Guid? actorUserId) =>
        new(permission, order.BranchId, actorUserId is { } actor && actor != Guid.Empty ? actor : null, null, group);

    private static Dictionary<string, string> KitchenData(Order order, string type) => new()
    {
        ["orderId"] = order.Id.ToString(),
        ["orderNumber"] = order.OrderNumber.ToString(),
        ["branchId"] = order.BranchId.ToString(),
        ["type"] = type,
        ["path"] = "/kitchen",
        ["tag"] = $"kitchen-{order.Id}"
    };

    private sealed record KitchenAlertState(bool On, bool PushChanges);

    // Kitchen alerts need the board to be on (plan and the shop's switch) and the shop's "send kitchen alerts" option, and the
    // order must be one the board tracks.
    private async Task<KitchenAlertState> KitchenAlertsAsync(Order order, CancellationToken cancellationToken)
    {
        if (order.KitchenStatus is null || !await TenantPlanLookup.HasFeatureAsync(db, PlanFeatures.Kitchen, cancellationToken))
        {
            return new KitchenAlertState(false, false);
        }

        var settings = await db.TenantSettings
            .AsNoTracking()
            .Select(s => new { s.KitchenAlertsEnabled, s.KitchenPushChanges })
            .FirstOrDefaultAsync(cancellationToken);
        return settings is { KitchenAlertsEnabled: true }
            ? new KitchenAlertState(true, settings.KitchenPushChanges)
            : new KitchenAlertState(false, false);
    }

    private async Task SendToAudienceAsync(
        AudienceRequest request,
        Func<bool, (string Title, string Body)> text,
        Dictionary<string, string> data,
        string subject,
        CancellationToken cancellationToken,
        bool skipKitchenStaff = false,
        BellRow? bell = null)
    {
        // Everyone who should hear of it gets a bell row; a muted group only loses the device push.
        var group = request.MuteGroup;
        var members = await audience.ForAsync(request with { MuteGroup = null }, cancellationToken);
        if (skipKitchenStaff && members.Count > 0 && (await KitchenAlertsForBranchAsync(cancellationToken)))
        {
            // The kitchen staff get the ticket alert (no price) for the same order, so they are not pinged twice.
            var kitchenStaff = (await audience.UserIdsAsync(new AudienceRequest("kitchen.update", request.BranchId), cancellationToken)).ToHashSet();
            members = [.. members.Where(m => !kitchenStaff.Contains(m.UserId))];
        }

        if (bell is not null)
        {
            await SaveBellRowsAsync(members, bell, text, data, cancellationToken);
        }

        if (!fcmClient.IsConfigured && !huaweiClient.IsConfigured)
        {
            logger.LogInformation("Push notifications are not configured. Skipping send.");
            return;
        }

        if (group is not null && members.Count > 0)
        {
            var muted = await audience.MutedAsync([.. members.Select(m => m.UserId)], group, cancellationToken);
            members = [.. members.Where(m => !muted.Contains(m.UserId))];
        }

        foreach (var priced in new[] { true, false })
        {
            var ids = members.Where(m => m.SeesPrices == priced).Select(m => m.UserId).ToList();
            if (ids.Count == 0)
            {
                continue;
            }

            var tokens = await TokensAsync(ids, cancellationToken);
            var (title, body) = text(priced);
            await DeliverAsync(tokens, title, body, data, subject, cancellationToken);
        }
    }

    public sealed record BellRow(
        string Kind,
        Guid SubjectId,
        Func<bool, (string Title, string Body)>? Text = null,
        byte Severity = NotificationSeverity.Info);

    private async Task SaveBellRowsAsync(
        List<AudienceMember> members,
        BellRow bell,
        Func<bool, (string Title, string Body)> text,
        Dictionary<string, string> data,
        CancellationToken cancellationToken)
    {
        if (members.Count == 0)
        {
            return;
        }

        try
        {
            var now = DateTime.UtcNow;
            data.TryGetValue("path", out var path);
            Guid? bellBranchId = data.TryGetValue("branchId", out var branchText) && Guid.TryParse(branchText, out var parsedBranch) ? parsedBranch : null;
            foreach (var member in members)
            {
                var (title, body) = (bell.Text ?? text)(member.SeesPrices);
                db.Notifications.Add(new Notification
                {
                    UserId = member.UserId,
                    Kind = bell.Kind,
                    Severity = bell.Severity,
                    Title = title,
                    Body = body,
                    Path = path,
                    SubjectId = bell.SubjectId,
                    BranchId = bellBranchId,
                    CreatedAt = now
                });
            }

            await db.SaveChangesAsync(cancellationToken);

            // Order rows are a short-lived inbox; two weeks is plenty and keeps the list light.
            var ids = members.Select(m => m.UserId).ToList();
            var cutoff = now.AddDays(-RetentionDays);
            await db.Notifications
                .Where(n => ids.Contains(n.UserId) && n.CreatedAt < cutoff && NotificationKinds.Orders.Contains(n.Kind))
                .ExecuteDeleteAsync(cancellationToken);

            foreach (var userId in ids)
            {
                await hub.Clients.Group(HubNames.Groups.User(userId)).SendAsync(HubNames.Events.NotificationsChanged, cancellationToken);
            }
        }
        catch (Exception ex)
        {
            db.ChangeTracker.Clear();
            logger.LogWarning(ex, "Failed to save the bell rows for {Kind}.", bell.Kind);
        }
    }

    private async Task<bool> KitchenAlertsForBranchAsync(CancellationToken cancellationToken)
    {
        if (!await TenantPlanLookup.HasFeatureAsync(db, PlanFeatures.Kitchen, cancellationToken))
        {
            return false;
        }

        return await db.TenantSettings.AsNoTracking().Select(s => s.KitchenAlertsEnabled).FirstOrDefaultAsync(cancellationToken);
    }

    private Task<List<PushTarget>> TokensAsync(List<Guid> userIds, CancellationToken cancellationToken) =>
        db.PushNotificationTokens
            .AsNoTracking()
            .Where(t => t.IsActive && userIds.Contains(t.UserId))
            .Select(t => new PushTarget(t.Token, t.Platform))
            .Distinct()
            .ToListAsync(cancellationToken);

    private sealed record PushTarget(string Token, string Platform);

    private async Task DeliverAsync(
        List<PushTarget> tokens,
        string title,
        string body,
        Dictionary<string, string> data,
        string subject,
        CancellationToken cancellationToken)
    {
        if (tokens.Count == 0)
        {
            return;
        }

        var fcmTokens = tokens
            .Where(t => !string.Equals(t.Platform, PlatformHuawei, StringComparison.OrdinalIgnoreCase))
            .Select(t => t.Token)
            .Distinct()
            .ToList();
        var huaweiTokens = tokens
            .Where(t => string.Equals(t.Platform, PlatformHuawei, StringComparison.OrdinalIgnoreCase))
            .Select(t => t.Token)
            .Distinct()
            .ToList();

        foreach (var token in fcmTokens)
        {
            try
            {
                await fcmClient.SendAsync(token, title, body, data, cancellationToken);
            }
            catch (Exception ex)
            {
                logger.LogWarning(ex, "Failed to send push notification for {Subject}.", subject);
            }
        }

        foreach (var token in huaweiTokens)
        {
            try
            {
                await huaweiClient.SendAsync(token, title, body, data, cancellationToken);
            }
            catch (Exception ex)
            {
                logger.LogWarning(ex, "Failed to send Huawei push notification for {Subject}.", subject);
            }
        }
    }
}
