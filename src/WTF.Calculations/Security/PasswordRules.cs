namespace WTF.Calculations.Security;

public readonly record struct PasswordCheck(bool IsOk, IReadOnlyList<string> Problems);

// The rule for the password an owner picks from an invite link: long enough, not the username, not the shop name and not
// one of the most common choices. There are no composition rules (capitals, symbols), because length matters more.
public static class PasswordRules
{
    public const int OwnerMinLength = 12;

    public const int MaxLength = 100;

    public const string TooShort = "too-short";
    public const string TooLong = "too-long";
    public const string SameAsUsername = "same-as-username";
    public const string ContainsShopName = "contains-shop-name";
    public const string TooCommon = "too-common";

    private static readonly HashSet<string> Common = new(StringComparer.Ordinal)
    {
        "password1234", "password12345", "123456789012", "1234567890123", "qwertyuiop12", "qwertyuiopas", "iloveyou1234",
        "administrator", "welcome12345", "letmein12345", "changeme1234", "abcdefghijkl", "111111111111", "000000000000",
        "passwordpassword", "123123123123", "philippines1", "mahalkita123", "kapeng-barako"
    };

    public static PasswordCheck Check(string? password, string? username, string? shopName)
    {
        var value = password ?? string.Empty;
        var problems = new List<string>();

        if (value.Length < OwnerMinLength)
        {
            problems.Add(TooShort);
        }

        if (value.Length > MaxLength)
        {
            problems.Add(TooLong);
        }

        var lowered = value.ToLowerInvariant();
        var user = (username ?? string.Empty).Trim().ToLowerInvariant();
        if (user.Length > 0 && lowered == user)
        {
            problems.Add(SameAsUsername);
        }

        var shop = Squash(shopName);
        if (shop.Length >= 4 && Squash(value).Contains(shop, StringComparison.Ordinal))
        {
            problems.Add(ContainsShopName);
        }

        if (Common.Contains(lowered))
        {
            problems.Add(TooCommon);
        }

        return new PasswordCheck(problems.Count == 0, problems);
    }

    private static string Squash(string? text) =>
        new((text ?? string.Empty).ToLowerInvariant().Where(char.IsLetterOrDigit).ToArray());
}
