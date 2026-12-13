namespace WTF.Calculations.Inventory;

public record TransferAlertLine(string ItemName, decimal Quantity, string Unit);

// The words of the "stock arrived" alert, for the device push and the bell row alike (they are the same text). The staging seed
// uses it too, so a row it writes reads exactly like one the app writes.
public static class TransferAlertRules
{
    private const int MaxNamed = 3;
    private const int MaxBodyLength = 280;

    public static string ArrivedTitle(string toBranchName) => $"Stock arrived at {toBranchName}";

    public static string ArrivedBody(string fromBranchName, IReadOnlyList<TransferAlertLine> lines)
    {
        var named = lines
            .Take(MaxNamed)
            .Select(l => $"{l.ItemName} {l.Quantity.ToString("0.###", System.Globalization.CultureInfo.InvariantCulture)} {l.Unit}".TrimEnd());
        var more = lines.Count - MaxNamed;
        var list = string.Join(", ", named) + (more > 0 ? $" +{more} more" : string.Empty);
        var count = lines.Count == 1 ? "1 item" : $"{lines.Count} items";
        var body = $"{count} from {fromBranchName}: {list}";

        return body.Length <= MaxBodyLength ? body : body[..(MaxBodyLength - 1)] + "…";
    }
}
