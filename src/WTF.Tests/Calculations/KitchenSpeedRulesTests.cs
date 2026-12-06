using WTF.Calculations.Kitchen;

namespace WTF.Tests.Calculations;

public class KitchenSpeedRulesTests
{
    private static readonly DateTime Taken = new(2026, 12, 1, 4, 0, 0, DateTimeKind.Utc);

    private static KitchenTimes Times(int? started, int? ready, int? served) => new(
        Taken,
        started is { } s ? Taken.AddMinutes(s) : null,
        ready is { } r ? Taken.AddMinutes(r) : null,
        served is { } v ? Taken.AddMinutes(v) : null);

    [Fact]
    public void Steps_AreMeasuredFromTheStepBefore()
    {
        var t = Times(2, 9, 12);

        KitchenSpeedRules.WaitMinutes(t).ShouldBe(2d);
        KitchenSpeedRules.MakingMinutes(t).ShouldBe(7d);
        KitchenSpeedRules.PickupMinutes(t).ShouldBe(3d);
        KitchenSpeedRules.TotalMinutes(t).ShouldBe(9d);
    }

    [Fact]
    public void Steps_AreUnknownWhenATimeIsMissing()
    {
        var t = Times(null, 8, null);

        KitchenSpeedRules.WaitMinutes(t).ShouldBeNull();
        KitchenSpeedRules.MakingMinutes(t).ShouldBeNull();
        KitchenSpeedRules.PickupMinutes(t).ShouldBeNull();
        KitchenSpeedRules.TotalMinutes(t).ShouldBe(8d);
    }

    [Theory]
    [InlineData(9.9, 10, false)]
    [InlineData(10.0, 10, false)]
    [InlineData(10.1, 10, true)]
    public void IsOverTarget_OnlyCountsOrdersSlowerThanTheTarget(double minutes, int target, bool expected) =>
        KitchenSpeedRules.IsOverTarget(minutes, target).ShouldBe(expected);

    [Fact]
    public void IsOverTarget_UnknownTimeIsNeverOver() => KitchenSpeedRules.IsOverTarget(null, 10).ShouldBeFalse();

    [Theory]
    [InlineData(0, false)]
    [InlineData(1, true)]
    [InlineData(120, true)]
    [InlineData(121, false)]
    public void IsValidTarget_AllowsOneToOneTwentyMinutes(int minutes, bool expected) =>
        KitchenSpeedRules.IsValidTarget(minutes).ShouldBe(expected);

    [Fact]
    public void Summarize_AveragesEachStepOverTheOrdersThatHaveIt()
    {
        var summary = KitchenSpeedRules.Summarize(
            [Times(2, 8, 10), Times(4, 14, null), Times(null, 6, null)],
            10);

        summary.OrderCount.ShouldBe(3);
        summary.AverageWaitMinutes.ShouldBe(3d);
        summary.WaitCount.ShouldBe(2);
        summary.AverageMakingMinutes.ShouldBe(8d);
        summary.MakingCount.ShouldBe(2);
        summary.AveragePickupMinutes.ShouldBe(2d);
        summary.PickupCount.ShouldBe(1);
        summary.AverageTotalMinutes.ShouldNotBeNull().ShouldBe(28d / 3, 0.0001);
        summary.TotalCount.ShouldBe(3);
        summary.OverTargetCount.ShouldBe(1);
        summary.OverTargetPercent.ShouldBe(33.33m);
    }

    [Fact]
    public void Summarize_NoOrdersGivesUnknownAveragesAndZeroPercent()
    {
        var summary = KitchenSpeedRules.Summarize([], 10);

        summary.OrderCount.ShouldBe(0);
        summary.AverageTotalMinutes.ShouldBeNull();
        summary.OverTargetPercent.ShouldBe(0m);
    }
}
