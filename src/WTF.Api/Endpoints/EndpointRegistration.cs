namespace WTF.Api.Endpoints;

public static class EndpointRegistration
{
    /// <summary>Maps every HTTP API endpoint (the SignalR hub and SPA fallback stay in Program.cs).</summary>
    public static IEndpointRouteBuilder MapAppEndpoints(this IEndpointRouteBuilder app)
    {
        app.MapGet("/api", () => "Welcome to the WTF API!");
        app.MapAuth()
            .MapLoyalty()
            .MapProducts()
            .MapCatalog()
            .MapUnsyncedOrders()
            .MapOrders()
            .MapKitchen()
            .MapConversations()
            .MapCustomers()
            .MapOrderLinks()
            .MapPublicOrderLinks()
            .MapUsers()
            .MapRoles()
            .MapDashboard()
            .MapPushNotifications()
            .MapReports()
            .MapSync()
            .MapPromotions()
            .MapItems()
            .MapStockWaste()
            .MapRefundReasons()
            .MapExpenses()
            .MapBranches()
            .MapStockCounts()
            .MapStockTransfers()
            .MapSuppliers()
            .MapStockReceipts()
            .MapReordering()
            .MapPurchaseOrders()
            .MapNotifications()
            .MapAudit()
            .MapSchemaScriptHistory()
            .MapSubscriptions()
            .MapOnboarding()
            .MapPlatform()
            .MapPing();

        return app;
    }
}
