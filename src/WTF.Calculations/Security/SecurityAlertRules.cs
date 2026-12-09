namespace WTF.Calculations.Security;

// The words of every security alert, for the device push and the bell row alike (they are the same text). The staging seed
// uses it too, so a row it writes reads exactly like one the app writes.
public static class SecurityAlertRules
{
    public const string LockedTitle = "Account locked";

    public static string LockedBody(string fullName, int failures = LoginLockoutRules.MaxFailures) =>
        $"{fullName.Trim()} was locked out after {failures} wrong passwords";
}
