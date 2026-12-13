namespace WTF.Api.Features.Notifications;

public sealed record NotificationGroupInfo(string Key, string Label, string Description, string[] Permissions, bool CanMute);

// The groups a person can mute on the Alerts page. A group is listed only for people whose permissions can ever send them
// something in it. Subscription and held-order review reminders are listed as always on: money and approvals cannot be muted.
public static class NotificationGroups
{
    public const string Orders = "orders";
    public const string Chat = "chat";
    public const string Kitchen = "kitchen";
    public const string Stock = "stock";
    public const string Subscription = "subscription";
    public const string HeldOrders = "held-orders";
    public const string Security = "security";
    public const string Approvals = "approvals";
    public const string Transfers = "transfers";

    public static readonly IReadOnlyList<NotificationGroupInfo> All =
    [
        new(Orders, "Orders", "New orders, online orders, orders completed or cancelled, and when an order is ready.", ["orders.write"], true),
        new(Chat, "Customer chat", "Messages customers send on their orders.", ["chat.write"], true),
        new(Kitchen, "Kitchen", "New tickets for the kitchen board.", ["kitchen.update"], true),
        new(Stock, "Stock and waste", "Low stock, stock reminders and waste waiting for review.", ["stock.read", "stock.waste.review"], true),
        new(Transfers, "Stock transfers", "Stock arrived at your branch from another branch.", ["stock.read"], true),
        new(Subscription, "Subscription", "When the subscription is about to end. Always on.", ["subscription.billing"], false),
        new(HeldOrders, "Offline orders to review", "Offline sales waiting for a decision. Always on.", ["orders.override"], false),
        new(Security, "Security", "When someone is locked out after wrong passwords. Always on.", ["users.write"], false),
        new(Approvals, "Void approvals", "Cancel and refund requests waiting for a manager, and the answer to your own. Always on.", ["orders.void.approve", "orders.write"], false)
    ];

    public static bool IsMutable(string key) => All.Any(g => g.Key == key && g.CanMute);

    public static IEnumerable<NotificationGroupInfo> VisibleTo(IReadOnlySet<string> permissions) =>
        All.Where(g => g.Permissions.Any(permissions.Contains));

    // The group a saved notification kind belongs to, or null when it cannot be muted.
    public static string? ForKind(string kind) => kind switch
    {
        NotificationKinds.StockAlert or NotificationKinds.WasteReview => Stock,
        NotificationKinds.OrderCreated or NotificationKinds.OnlineOrder or NotificationKinds.OrderStatus or NotificationKinds.OrderReady => Orders,
        NotificationKinds.StockTransferred => Transfers,
        NotificationKinds.OrderMessage => Chat,
        NotificationKinds.KitchenTicket or NotificationKinds.KitchenChange or NotificationKinds.KitchenStop => Kitchen,
        _ => null
    };
}
