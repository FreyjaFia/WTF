namespace WTF.Calculations.Orders;

public static class VoidApprovalRules
{
    public const byte ModeOff = 0;
    public const byte ModeRefunds = 1;
    public const byte ModeRefundsAndCancels = 2;

    public const byte ApprovalNone = 0;
    public const byte ApprovalDirect = 1;
    public const byte ApprovalOnTheSpot = 2;
    public const byte ApprovalRemote = 3;

    public const byte StatusOpen = 0;
    public const byte StatusApproved = 1;
    public const byte StatusRejected = 2;
    public const byte StatusCancelled = 3;
    public const byte StatusExpired = 4;
    public const byte StatusStale = 5;

    public const int DefaultExpiryMinutes = 720;
    public const int MinExpiryMinutes = 15;
    public const int MaxExpiryMinutes = 10080;
    public const int MaxDecisionNoteLength = 200;

    public const string ApprovalInvalidMessage = "The manager name or password is wrong, or they cannot approve this.";
    public const string ApprovalRequiredMessage = "A manager has to approve this first.";
    public const string OrderChangedMessage = "This order changed. Ask again.";
    public const string RequestExpiredMessage = "This request has expired. Ask again.";
    public const string RequestClosedMessage = "This request was already decided.";
    public const string DecisionNoteRequiredMessage = "Write why it is not approved.";

    public static bool IsValidMode(int mode) => mode is ModeOff or ModeRefunds or ModeRefundsAndCancels;

    public static int ClampExpiryMinutes(int minutes) => Math.Clamp(minutes, MinExpiryMinutes, MaxExpiryMinutes);

    public static bool NeedsApproval(byte mode, byte kind, bool canVoidDirectly)
    {
        if (canVoidDirectly)
        {
            return false;
        }

        return kind == RefundRules.KindRefunded
            ? mode is ModeRefunds or ModeRefundsAndCancels
            : mode == ModeRefundsAndCancels;
    }

    public static DateTime ExpiresAt(DateTime requestedAt, int expiryMinutes) =>
        requestedAt.AddMinutes(ClampExpiryMinutes(expiryMinutes));

    public static bool IsExpired(DateTime expiresAt, DateTime now) => now >= expiresAt;

    public static bool OrderChanged(decimal snapshotTotal, DateTime? snapshotUpdatedAt, decimal currentTotal, DateTime? currentUpdatedAt) =>
        snapshotTotal != currentTotal || snapshotUpdatedAt != currentUpdatedAt;

    public static bool CanApprove(Guid requesterId, Guid approverId) => requesterId != approverId;

    public static string StatusLabel(byte status) => status switch
    {
        StatusOpen => "Waiting",
        StatusApproved => "Approved",
        StatusRejected => "Not approved",
        StatusCancelled => "Cancelled",
        StatusExpired => "Expired",
        StatusStale => "Order changed",
        _ => "Unknown"
    };
}
