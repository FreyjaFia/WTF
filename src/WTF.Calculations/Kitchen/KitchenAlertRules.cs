namespace WTF.Calculations.Kitchen;

// The words and the grouping rule of the kitchen push alerts. Pure text and counting: who is told and when lives in the API.
// Nothing here ever sees a price, a payment, a phone number or an address, so none can leak into a kitchen alert.
public static class KitchenAlertRules
{
    public const int PreviewLines = 3;
    public const int BurstTickets = 3;
    public const int BurstSeconds = 10;

    // "2x Latte (Iced), 1x Croissant, 1x Mocha, +2 more": the first lines the board shows, then how many are left.
    public static string TicketBody(IReadOnlyList<KitchenLine> lines)
    {
        if (lines.Count == 0)
        {
            return "Open the kitchen board.";
        }

        var shown = lines.Take(PreviewLines).Select(l => $"{l.Quantity}x {l.Label}").ToList();
        var left = lines.Count - shown.Count;
        if (left > 0)
        {
            shown.Add($"+{left} more");
        }

        return string.Join(", ", shown);
    }

    public static string TicketTitle(string label) => $"Kitchen ticket {label}";

    // More than BurstTickets tickets started for one branch inside BurstSeconds: from the next one on, one summary replaces them.
    public static bool IsBurst(int ticketsInWindow) => ticketsInWindow > BurstTickets;

    public static string BurstTitle(int tickets) => $"{tickets} new kitchen tickets";

    public const string BurstBody = "Open the kitchen board.";

    public static string ChangedTitle(string label) => $"Order {label} changed";

    public static string AddedTitle(string label) => $"Order {label}: items added";

    public static string StopTitle(string label) => $"Stop making order {label}";

    public static string StopBody(string? actorFirstName) =>
        string.IsNullOrWhiteSpace(actorFirstName) ? "Cancelled" : $"Cancelled by {actorFirstName.Trim()}";

    public static string ReadyTitle(string label) => $"Order {label} is ready";

    // The customer's first name or the order label, never a phone number or an address.
    public static string ReadyBody(string? customerFirstName, string label) =>
        string.IsNullOrWhiteSpace(customerFirstName) ? label : customerFirstName.Trim();

    public static string FirstName(string? fullName)
    {
        var name = fullName?.Trim();
        if (string.IsNullOrEmpty(name))
        {
            return string.Empty;
        }

        var space = name.IndexOf(' ');
        return space < 0 ? name : name[..space];
    }
}
