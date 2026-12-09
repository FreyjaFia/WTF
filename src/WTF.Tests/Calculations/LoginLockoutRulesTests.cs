using WTF.Calculations.Security;

namespace WTF.Tests.Calculations;

public class LoginLockoutRulesTests
{
    private static readonly DateTime T0 = new(2026, 12, 9, 8, 0, 0, DateTimeKind.Utc);

    private static LoginEvent Fail(double minutes) => new(T0.AddMinutes(minutes), false);

    private static LoginEvent Ok(double minutes) => new(T0.AddMinutes(minutes), true);

    private static IEnumerable<LoginEvent> Fails(int count, double spacingMinutes = 1) =>
        Enumerable.Range(0, count).Select(i => Fail(i * spacingMinutes));

    [Theory]
    [InlineData(1)]
    [InlineData(4)]
    public void FewerThanFiveFailures_AreNotLocked(int failures)
    {
        LoginLockoutRules.LockedUntil(Fails(failures), T0.AddMinutes(5)).ShouldBeNull();
    }

    [Fact]
    public void TheFifthFailureLocksForFifteenMinutesFromThatFailure()
    {
        var until = LoginLockoutRules.LockedUntil(Fails(5), T0.AddMinutes(5));

        until.ShouldBe(T0.AddMinutes(4 + 15));
    }

    [Fact]
    public void ALockEndsAfterFifteenMinutes()
    {
        var events = Fails(5).ToList();

        LoginLockoutRules.LockedUntil(events, T0.AddMinutes(4 + 14.9)).ShouldNotBeNull();
        LoginLockoutRules.LockedUntil(events, T0.AddMinutes(4 + 15)).ShouldBeNull();
    }

    [Fact]
    public void FailuresSpreadOverMoreThanFifteenMinutesDoNotLock()
    {
        LoginLockoutRules.LockedUntil(Fails(5, spacingMinutes: 4), T0.AddMinutes(20)).ShouldBeNull();
    }

    [Fact]
    public void FiveFailuresInsideTheWindowLockEvenWhenOlderOnesFellOut()
    {
        var events = new[] { Fail(0), Fail(1), Fail(20), Fail(21), Fail(22), Fail(23), Fail(24) };

        LoginLockoutRules.LockedUntil(events, T0.AddMinutes(25)).ShouldBe(T0.AddMinutes(24 + 15));
    }

    [Fact]
    public void ARightPasswordStartsTheCountAgain()
    {
        var events = Fails(4).Append(Ok(5)).Append(Fail(6)).ToList();

        LoginLockoutRules.LockedUntil(events, T0.AddMinutes(7)).ShouldBeNull();
    }

    [Fact]
    public void AfterALockEndsTheCountStartsFromZero()
    {
        var events = Fails(5).Append(Fail(30)).ToList();

        LoginLockoutRules.LockedUntil(events, T0.AddMinutes(31)).ShouldBeNull();
        LoginLockoutRules.LockedUntil(events.Concat([Fail(31), Fail(32), Fail(33), Fail(34)]), T0.AddMinutes(35)).ShouldBe(T0.AddMinutes(34 + 15));
    }

    [Fact]
    public void ARightPasswordDuringALockDoesNotLiftIt()
    {
        var events = Fails(5).Append(Ok(6)).ToList();

        LoginLockoutRules.LockedUntil(events, T0.AddMinutes(7)).ShouldBe(T0.AddMinutes(4 + 15));
    }

    [Fact]
    public void TheOrderOfTheEventsDoesNotMatter()
    {
        LoginLockoutRules.LockedUntil(Fails(5).Reverse(), T0.AddMinutes(5)).ShouldBe(T0.AddMinutes(4 + 15));
    }

    [Theory]
    [InlineData("  Ana.Reyes ", "ana.reyes")]
    [InlineData("ALEM", "alem")]
    [InlineData(null, "")]
    public void TheKeyIsTheTrimmedLowerCaseName(string? typed, string expected)
    {
        LoginLockoutRules.KeyFor(typed).ShouldBe(expected);
    }

    [Fact]
    public void ALongTypedNameIsCutToTheColumnLength()
    {
        LoginLockoutRules.KeyFor(new string('A', 80)).Length.ShouldBe(LoginLockoutRules.MaxUsernameKeyLength);
    }

    [Theory]
    [InlineData(0.2, 1)]
    [InlineData(61.5, 62)]
    [InlineData(900, 900)]
    public void RetryAfterRoundsUpToWholeSeconds(double seconds, int expected)
    {
        LoginLockoutRules.RetryAfterSeconds(T0.AddSeconds(seconds), T0).ShouldBe(expected);
    }
}
