namespace WTF.Calculations.Branding;

public static class BrandRules
{
    public const string ThemeLight = "light";
    public const string ThemeCafe = "cafe";
    public const int MaxWebsiteLength = 300;

    public static bool IsValidTheme(string? value) => value is ThemeLight or ThemeCafe;

    public static bool ShowPoweredBy(IReadOnlySet<string> planFeatures) => !planFeatures.Contains(Subscriptions.PlanFeatures.WhiteLabel);

    public static bool HasBrandLook(IReadOnlySet<string> planFeatures) => planFeatures.Contains(Subscriptions.PlanFeatures.Branding);

    // Only plain web addresses: http or https, a real host, no user name or password in it. Returns the cleaned form.
    public static bool TryNormalizeWebsite(string? value, out string? normalized)
    {
        normalized = null;
        var text = value?.Trim();
        if (string.IsNullOrEmpty(text))
        {
            return true;
        }

        if (text.Length > MaxWebsiteLength)
        {
            return false;
        }

        if (!text.Contains("://", StringComparison.Ordinal))
        {
            text = "https://" + text;
        }

        if (!Uri.TryCreate(text, UriKind.Absolute, out var uri)
            || (uri.Scheme != Uri.UriSchemeHttp && uri.Scheme != Uri.UriSchemeHttps)
            || !string.IsNullOrEmpty(uri.UserInfo)
            || !uri.Host.Contains('.', StringComparison.Ordinal))
        {
            return false;
        }

        normalized = uri.GetLeftPart(UriPartial.Path) + uri.Query;
        if (normalized.EndsWith('/') && uri.AbsolutePath == "/" && string.IsNullOrEmpty(uri.Query))
        {
            normalized = normalized.TrimEnd('/');
        }

        return normalized.Length <= MaxWebsiteLength;
    }
}
