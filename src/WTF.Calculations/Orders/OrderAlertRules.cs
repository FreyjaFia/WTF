namespace WTF.Calculations.Orders;

// The words of every order alert, for the device push and the bell row alike (they are the same text). The staging seed uses it
// too, so a row it writes reads exactly like one the app writes.
public static class OrderAlertRules
{
    public const string OnlineOrderTitle = "New online order";

    public static string CreatedTitle(bool completed) => completed ? "Order completed" : "New order created";

    public static string StatusTitle(string statusLabel) => $"Order {statusLabel}";

    public static string OrderBody(string label, decimal totalAmount, bool seesPrices) =>
        seesPrices ? $"Order {label} • PHP {totalAmount:N2}" : $"Order {label}";

    public static string OnlineOrderBody(string label, string? customerName, string? fulfillment, decimal totalAmount, bool seesPrices)
    {
        var parts = new List<string> { $"Order {label}" };
        if (!string.IsNullOrWhiteSpace(customerName))
        {
            parts.Add(customerName.Trim());
        }

        if (!string.IsNullOrWhiteSpace(fulfillment))
        {
            parts.Add(fulfillment.Trim());
        }

        if (seesPrices)
        {
            parts.Add($"PHP {totalAmount:N2}");
        }

        return string.Join(" · ", parts);
    }

    public static string MessageTitle(string label) => $"New message on order {label}";

    public static string MessageBody(string? customerName, string preview)
    {
        var who = string.IsNullOrWhiteSpace(customerName) ? "Customer" : customerName.Trim();
        return $"{who}: {preview}";
    }
}
