namespace WTF.Api.Features.Notifications;

public static class NotificationKinds
{
    public const string StockAlert = "StockAlert";
    public const string WasteReview = "WasteReview";
    public const string Subscription = "Subscription";
    public const string HeldOrderReview = "HeldOrderReview";
    public const string OrderCreated = "OrderCreated";
    public const string OnlineOrder = "OnlineOrder";
    public const string OrderStatus = "OrderStatus";
    public const string OrderReady = "OrderReady";
    public const string OrderMessage = "OrderMessage";
    public const string KitchenTicket = "KitchenTicket";
    public const string KitchenChange = "KitchenChange";
    public const string KitchenStop = "KitchenStop";
    public const string UserLocked = "UserLocked";
    public const string VoidRequested = "VoidRequested";
    public const string VoidDecided = "VoidDecided";
    public const string StockTransferred = "StockTransferred";

    public static readonly string[] Orders =
    [
        OrderCreated, OnlineOrder, OrderStatus, OrderReady, OrderMessage, KitchenTicket, KitchenChange, KitchenStop
    ];

    public static readonly string[] OrderSubjects = [.. Orders, VoidRequested, VoidDecided];
}

public static class NotificationSeverity
{
    public const byte Info = 0;
    public const byte Warning = 1;
    public const byte Critical = 2;
}
