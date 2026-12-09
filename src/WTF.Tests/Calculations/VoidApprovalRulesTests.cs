using WTF.Calculations.Orders;

namespace WTF.Tests.Calculations;

public class VoidApprovalRulesTests
{
    [Theory]
    [InlineData(0, 2, false, false)]
    [InlineData(0, 1, false, false)]
    [InlineData(1, 2, false, true)]
    [InlineData(1, 1, false, false)]
    [InlineData(2, 2, false, true)]
    [InlineData(2, 1, false, true)]
    [InlineData(1, 2, true, false)]
    [InlineData(2, 1, true, false)]
    public void NeedsApproval_DependsOnTheModeTheKindAndWhetherThePersonMayVoidDirectly(byte mode, byte kind, bool direct, bool expected)
    {
        VoidApprovalRules.NeedsApproval(mode, kind, direct).ShouldBe(expected);
    }

    [Theory]
    [InlineData(0, true)]
    [InlineData(1, true)]
    [InlineData(2, true)]
    [InlineData(3, false)]
    [InlineData(-1, false)]
    public void IsValidMode_AcceptsOnlyTheThreeModes(int mode, bool expected)
    {
        VoidApprovalRules.IsValidMode(mode).ShouldBe(expected);
    }

    [Theory]
    [InlineData(0, 15)]
    [InlineData(720, 720)]
    [InlineData(999999, 10080)]
    public void ClampExpiryMinutes_KeepsTheWaitReasonable(int minutes, int expected)
    {
        VoidApprovalRules.ClampExpiryMinutes(minutes).ShouldBe(expected);
    }

    [Fact]
    public void ARequestExpiresAtTheEndOfItsWait()
    {
        var requested = new DateTime(2026, 12, 9, 8, 0, 0, DateTimeKind.Utc);
        var expires = VoidApprovalRules.ExpiresAt(requested, 720);

        expires.ShouldBe(requested.AddHours(12));
        VoidApprovalRules.IsExpired(expires, expires.AddSeconds(-1)).ShouldBeFalse();
        VoidApprovalRules.IsExpired(expires, expires).ShouldBeTrue();
    }

    [Fact]
    public void OrderChanged_SeesATotalOrATimeThatMoved()
    {
        var at = new DateTime(2026, 12, 9, 8, 0, 0, DateTimeKind.Utc);

        VoidApprovalRules.OrderChanged(180m, at, 180m, at).ShouldBeFalse();
        VoidApprovalRules.OrderChanged(180m, at, 200m, at).ShouldBeTrue();
        VoidApprovalRules.OrderChanged(180m, at, 180m, at.AddMinutes(1)).ShouldBeTrue();
    }

    [Fact]
    public void NobodyApprovesTheirOwnRequest()
    {
        var one = Guid.NewGuid();

        VoidApprovalRules.CanApprove(one, one).ShouldBeFalse();
        VoidApprovalRules.CanApprove(one, Guid.NewGuid()).ShouldBeTrue();
    }
}
