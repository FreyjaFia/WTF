using WTF.Calculations.Orders;

namespace WTF.Tests.Calculations;

public class VoidAlertRulesTests
{
    [Fact]
    public void ARequestAlertNamesThePersonTheOrderAndTheReason_AndTheAmountOnlyForThoseWhoSeePrices()
    {
        VoidAlertRules.RequestedTitle(RefundRules.KindRefunded).ShouldBe("Refund needs approval");
        VoidAlertRules.RequestedTitle(RefundRules.KindCancelled).ShouldBe("Cancel needs approval");
        VoidAlertRules.RequestedBody(" Ben ", "#231", 185m, "Spilled or dropped", true)
            .ShouldBe("Ben asks to void order #231 • PHP 185.00 • Spilled or dropped");
        VoidAlertRules.RequestedBody("Ben", "#231", 185m, "Spilled or dropped", false)
            .ShouldBe("Ben asks to void order #231 • Spilled or dropped");
    }

    [Fact]
    public void ARejectionCarriesTheManagersNote()
    {
        VoidAlertRules.DecidedTitle(RefundRules.KindRefunded, VoidApprovalRules.StatusRejected).ShouldBe("Refund not approved");
        VoidAlertRules.DecidedBody(RefundRules.KindRefunded, VoidApprovalRules.StatusRejected, "#231", " Customer already left ")
            .ShouldBe("Refund for order #231 was not approved: Customer already left");
        VoidAlertRules.DecidedBody(RefundRules.KindCancelled, VoidApprovalRules.StatusRejected, "#231", null)
            .ShouldBe("Cancel for order #231 was not approved");
    }

    [Fact]
    public void AnExpiredOrStaleRequestSaysSo()
    {
        VoidAlertRules.DecidedTitle(RefundRules.KindRefunded, VoidApprovalRules.StatusExpired).ShouldBe("Request expired");
        VoidAlertRules.DecidedTitle(RefundRules.KindRefunded, VoidApprovalRules.StatusStale).ShouldBe("Order changed");
        VoidAlertRules.DecidedBody(RefundRules.KindRefunded, VoidApprovalRules.StatusStale, "#231", null)
            .ShouldBe("Order #231 changed, so the refund request was closed. Ask again.");
    }
}
