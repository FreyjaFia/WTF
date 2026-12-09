using WTF.Calculations.Orders;
using WTF.Calculations.Sales;

namespace WTF.Tests.Calculations;

public class RefundRulesTests
{
    private static RefundRules.ReasonFacts Reason(bool active = true, bool requiresNote = false, byte appliesTo = RefundRules.AppliesToBoth) =>
        new("Wrong order made", active, requiresNote, appliesTo);

    [Theory]
    [InlineData(OrderStatuses.Completed, RefundRules.KindRefunded)]
    [InlineData(OrderStatuses.Pending, RefundRules.KindCancelled)]
    public void KindFor_PaidOrPendingOrder_GivesTheKind(int statusId, byte expected)
    {
        RefundRules.KindFor(statusId).ShouldBe(expected);
    }

    [Theory]
    [InlineData(OrderStatuses.Cancelled)]
    [InlineData(OrderStatuses.Refunded)]
    [InlineData(OrderStatuses.PendingApproval)]
    public void KindFor_OtherStatus_GivesNothing(int statusId)
    {
        RefundRules.KindFor(statusId).ShouldBeNull();
    }

    [Fact]
    public void Check_RefundWithoutReason_AsksForOne()
    {
        RefundRules.Check(RefundRules.KindRefunded, null, null).ShouldBe(RefundRules.ChooseReasonMessage);
    }

    [Fact]
    public void Check_CancelWithoutReason_IsFine()
    {
        RefundRules.Check(RefundRules.KindCancelled, null, null).ShouldBeNull();
    }

    [Fact]
    public void Check_InactiveReason_IsRefused()
    {
        RefundRules.Check(RefundRules.KindRefunded, Reason(active: false), "x").ShouldBe(RefundRules.ReasonUnavailableMessage);
    }

    [Theory]
    [InlineData(RefundRules.KindRefunded, RefundRules.AppliesToCancel)]
    [InlineData(RefundRules.KindCancelled, RefundRules.AppliesToRefund)]
    public void Check_ReasonForTheOtherKind_IsRefused(byte kind, byte appliesTo)
    {
        RefundRules.Check(kind, Reason(appliesTo: appliesTo), "x").ShouldBe(RefundRules.ReasonUnavailableMessage);
    }

    [Theory]
    [InlineData(null)]
    [InlineData("  ")]
    public void Check_ReasonThatNeedsANote_RefusesABlankNote(string? note)
    {
        RefundRules.Check(RefundRules.KindRefunded, Reason(requiresNote: true), note).ShouldBe(RefundRules.NoteRequiredMessage);
    }

    [Fact]
    public void Check_ReasonThatNeedsANote_AcceptsOne()
    {
        RefundRules.Check(RefundRules.KindRefunded, Reason(requiresNote: true), "Customer left").ShouldBeNull();
    }

    [Fact]
    public void Check_RefundWithAnyOtherReasonNeedsNoNote()
    {
        RefundRules.Check(RefundRules.KindRefunded, Reason(), null).ShouldBeNull();
    }

    [Theory]
    [InlineData(100.50, null, 100.50, 100.50)]
    [InlineData(100.0, 20.0, 100.0, 120.0)]
    [InlineData(100.0, 0.0, 100.0, 100.0)]
    [InlineData(-5.0, null, 0.0, 0.0)]
    public void GiveBack_IsTheOrderTotalAndTheTips(double total, double? tips, double amount, double everything)
    {
        var tipsValue = tips is null ? (decimal?)null : (decimal)tips.Value;

        RefundRules.AmountToGiveBack((decimal)total).ShouldBe((decimal)amount);
        RefundRules.TotalToGiveBack((decimal)total, tipsValue).ShouldBe((decimal)everything);
    }

    [Fact]
    public void TipsToGiveBack_NoTips_IsNull()
    {
        RefundRules.TipsToGiveBack(0m).ShouldBeNull();
        RefundRules.TipsToGiveBack(null).ShouldBeNull();
        RefundRules.TipsToGiveBack(15m).ShouldBe(15m);
    }

    [Fact]
    public void DefaultReasons_EndWithTheCatchAllThatNeedsANote()
    {
        RefundRules.DefaultReasons.Count.ShouldBe(7);
        var other = RefundRules.DefaultReasons.Last();
        other.Name.ShouldBe("Other");
        other.RequiresNote.ShouldBeTrue();
        other.IsSystem.ShouldBeTrue();
        RefundRules.DefaultReasons.Select(r => r.Name).Distinct().Count().ShouldBe(7);
    }

    [Fact]
    public void TotalsByReason_CountsAndAddsUpPerReasonBiggestCountFirst()
    {
        var totals = RefundReportRules.TotalsByReason(
        [
            ("Wrong order made", 100m),
            ("Spilled or dropped", 250m),
            ("Wrong order made", 50m),
            ("Not recorded", 90m)
        ]);

        totals.Select(t => (t.ReasonName, t.Count, t.Amount)).ShouldBe(
        [
            ("Wrong order made", 2, 150m),
            ("Spilled or dropped", 1, 250m),
            ("Not recorded", 1, 90m)
        ]);
    }
}
