using WTF.Calculations.Security;

namespace WTF.Tests.Calculations;

public class SecurityAlertRulesTests
{
    [Fact]
    public void TheLockedAlertNamesThePersonAndTheCount()
    {
        SecurityAlertRules.LockedTitle.ShouldBe("Account locked");
        SecurityAlertRules.LockedBody("  Ana Reyes ").ShouldBe("Ana Reyes was locked out after 5 wrong passwords");
    }
}
