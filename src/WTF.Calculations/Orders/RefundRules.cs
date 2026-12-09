using WTF.Calculations.Sales;

namespace WTF.Calculations.Orders;

public static class RefundRules
{
    public const byte KindCancelled = 1;
    public const byte KindRefunded = 2;

    public const byte AppliesToCancel = 1;
    public const byte AppliesToRefund = 2;
    public const byte AppliesToBoth = 3;

    public const int MaxNoteLength = 500;

    public const string ChooseReasonMessage = "Choose a reason.";
    public const string NoteRequiredMessage = "Write a note for this reason.";
    public const string ReasonUnavailableMessage = "That reason is no longer available. Choose another.";

    public sealed record ReasonFacts(string Name, bool IsActive, bool RequiresNote, byte AppliesTo);

    public sealed record DefaultReason(string Name, bool RequiresNote, byte AppliesTo, int SortOrder, bool IsSystem);

    public static readonly IReadOnlyList<DefaultReason> DefaultReasons =
    [
        new("Wrong order made", false, AppliesToBoth, 10, false),
        new("Customer changed their mind", false, AppliesToBoth, 20, false),
        new("Quality or taste complaint", false, AppliesToRefund, 30, false),
        new("Spilled or dropped", false, AppliesToBoth, 40, false),
        new("Duplicate or wrong charge", false, AppliesToRefund, 50, false),
        new("Payment problem", false, AppliesToRefund, 60, false),
        new("Other", true, AppliesToBoth, 90, true)
    ];

    public static byte? KindFor(int statusId) => statusId switch
    {
        OrderStatuses.Completed => KindRefunded,
        OrderStatuses.Pending => KindCancelled,
        _ => null
    };

    public static byte AppliesToFlag(byte kind) => kind == KindRefunded ? AppliesToRefund : AppliesToCancel;

    public static bool Applies(byte appliesTo, byte kind) => (appliesTo & AppliesToFlag(kind)) != 0;

    public static string? Check(byte kind, ReasonFacts? reason, string? note)
    {
        if (reason is null)
        {
            return kind == KindRefunded ? ChooseReasonMessage : null;
        }

        if (!reason.IsActive || !Applies(reason.AppliesTo, kind))
        {
            return ReasonUnavailableMessage;
        }

        if (reason.RequiresNote && string.IsNullOrWhiteSpace(note))
        {
            return NoteRequiredMessage;
        }

        return null;
    }

    public static decimal AmountToGiveBack(decimal orderTotal) => Math.Max(0m, orderTotal);

    public static decimal? TipsToGiveBack(decimal? tips) => tips is > 0m ? tips : null;

    public static decimal TotalToGiveBack(decimal orderTotal, decimal? tips) =>
        AmountToGiveBack(orderTotal) + (TipsToGiveBack(tips) ?? 0m);
}

public static class RefundReportRules
{
    public sealed record ReasonTotal(string ReasonName, int Count, decimal Amount);

    public static List<ReasonTotal> TotalsByReason(IEnumerable<(string ReasonName, decimal Amount)> voids) =>
        [.. voids
            .GroupBy(v => v.ReasonName)
            .Select(g => new ReasonTotal(g.Key, g.Count(), g.Sum(v => v.Amount)))
            .OrderByDescending(t => t.Count)
            .ThenByDescending(t => t.Amount)
            .ThenBy(t => t.ReasonName, StringComparer.OrdinalIgnoreCase)];
}
