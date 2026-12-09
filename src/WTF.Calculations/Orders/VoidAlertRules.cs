namespace WTF.Calculations.Orders;

// The words of the void request alerts, for the device push and the bell row alike (they are the same text). The staging seed
// uses it too, so a row it writes reads exactly like one the app writes.
public static class VoidAlertRules
{
    public static string RequestedTitle(byte kind) =>
        kind == RefundRules.KindRefunded ? "Refund needs approval" : "Cancel needs approval";

    public static string RequestedBody(string requesterName, string label, decimal totalAmount, string reasonName, bool seesPrices)
    {
        var verb = $"{requesterName.Trim()} asks to void order {label}";
        return seesPrices
            ? $"{verb} • PHP {totalAmount:N2} • {reasonName}"
            : $"{verb} • {reasonName}";
    }

    public static string DecidedTitle(byte kind, byte status) => status switch
    {
        VoidApprovalRules.StatusRejected => kind == RefundRules.KindRefunded ? "Refund not approved" : "Cancel not approved",
        VoidApprovalRules.StatusExpired => "Request expired",
        VoidApprovalRules.StatusStale => "Order changed",
        _ => "Request closed"
    };

    public static string DecidedBody(byte kind, byte status, string label, string? decisionNote)
    {
        var what = kind == RefundRules.KindRefunded ? "Refund" : "Cancel";
        return status switch
        {
            VoidApprovalRules.StatusRejected => string.IsNullOrWhiteSpace(decisionNote)
                ? $"{what} for order {label} was not approved"
                : $"{what} for order {label} was not approved: {decisionNote.Trim()}",
            VoidApprovalRules.StatusExpired => $"{what} request for order {label} ran out of time. Ask again if it is still needed.",
            VoidApprovalRules.StatusStale => $"Order {label} changed, so the {what.ToLowerInvariant()} request was closed. Ask again.",
            _ => $"{what} request for order {label} was closed"
        };
    }
}
