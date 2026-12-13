using System.Globalization;

namespace WTF.Calculations.Branding;

public sealed record BrandPalette(
    string Brand,
    string BrandHover,
    string BrandInk,
    string BrandInkHover,
    string BrandOn,
    string BrandTint,
    string BrandTintInk,
    string FocusRing,
    string? Accent,
    string? AccentOn);

public sealed record ColorCheck(bool IsValid, string? Problem, string? Suggestion);

// Turns the shop's one or two colours into every colour the app needs, and decides whether a colour is allowed. Same
// arithmetic as shared/calculations/brand-colors.ts; both run the "brandPalette" and "colorCheck" cases in
// calculation-cases.json. Surfaces, status colours and charts never come from here.
public static class BrandPaletteRules
{
    public const string White = "#ffffff";
    public const string Black = "#000000";
    public const string LightestSurface = "#ffffff";
    public const string DarkestSurface = "#f6efe2";

    public const double MinimumTextContrast = 4.5;
    public const double MinimumMarkContrast = 3.0;
    public const double MinimumBrandAgainstSurface = 1.4;

    private const double HoverStep = 0.08;
    private const double TintLightness = 0.94;
    private const double TintMaxSaturation = 0.6;
    private const double AdjustStep = 0.01;
    private const int MaxAdjustSteps = 100;

    public static ColorCheck Check(string? hex)
    {
        if (!ColorRules.TryParseHex(hex, out var rgb))
        {
            return new ColorCheck(false, "Colour must look like #0f766e.", null);
        }

        var normal = ToHex(rgb);
        if (Contrast(normal, LightestSurface) < MinimumBrandAgainstSurface)
        {
            return new ColorCheck(false, "That colour is too light to see on a white page.", Suggest(normal));
        }

        return new ColorCheck(true, null, null);
    }

    public static ColorCheck CheckAccent(string? hex)
    {
        var basic = Check(hex);
        if (!basic.IsValid)
        {
            return basic;
        }

        ColorRules.TryParseHex(hex, out var rgb);
        var normal = ToHex(rgb);
        return Contrast(normal, LightestSurface) < MinimumMarkContrast
            ? new ColorCheck(false, "That accent is too light to stand out on white.", Suggest(normal, MinimumMarkContrast))
            : basic;
    }

    public static string Suggest(string hex, double target = MinimumTextContrast)
    {
        ColorRules.TryParseHex(hex, out var rgb);
        var (h, s, l) = ToHsl(rgb);
        for (var step = 0; step < MaxAdjustSteps && Contrast(FromHsl(h, s, l), LightestSurface) < target; step++)
        {
            l -= AdjustStep;
        }

        return FromHsl(h, s, l);
    }

    public static BrandPalette Derive(string primary, string? accent = null)
    {
        ColorRules.TryParseHex(primary, out var rgb);
        var brand = ToHex(rgb);
        var (h, s, l) = ToHsl(rgb);

        var on = Contrast(brand, White) >= Contrast(brand, Black) ? White : Black;
        var hover = FromHsl(h, s, l >= 0.2 ? l - HoverStep : l + HoverStep);
        var ink = AdjustDarker(h, s, l, DarkestSurface);
        var (inkH, inkS, inkL) = ToHsl(Rgb(ink));
        var inkHover = FromHsl(inkH, inkS, inkL - HoverStep);
        var tint = FromHsl(h, Math.Min(s, TintMaxSaturation), TintLightness);
        var tintInk = AdjustDarker(h, s, l, tint);

        string? accentHex = null;
        string? accentOn = null;
        if (accent is not null && ColorRules.TryParseHex(accent, out var accentRgb))
        {
            accentHex = ToHex(accentRgb);
            accentOn = Contrast(accentHex, White) >= Contrast(accentHex, Black) ? White : Black;
        }

        return new BrandPalette(brand, hover, ink, inkHover, on, tint, tintInk, ink, accentHex, accentOn);
    }

    public static double Contrast(string a, string b)
    {
        var la = Luminance(Rgb(a));
        var lb = Luminance(Rgb(b));
        var (hi, lo) = la >= lb ? (la, lb) : (lb, la);
        return (hi + 0.05) / (lo + 0.05);
    }

    private static string AdjustDarker(double h, double s, double l, string background)
    {
        var current = l;
        for (var step = 0; step < MaxAdjustSteps && Contrast(FromHsl(h, s, current), background) < MinimumTextContrast; step++)
        {
            current -= AdjustStep;
        }

        return FromHsl(h, s, Math.Max(current, 0));
    }

    private static (int R, int G, int B) Rgb(string hex)
    {
        ColorRules.TryParseHex(hex, out var rgb);
        return rgb;
    }

    private static double Luminance((int R, int G, int B) c) =>
        (0.2126 * Channel(c.R)) + (0.7152 * Channel(c.G)) + (0.0722 * Channel(c.B));

    private static double Channel(int value)
    {
        var s = value / 255.0;
        return s <= 0.03928 ? s / 12.92 : Math.Pow((s + 0.055) / 1.055, 2.4);
    }

    private static (double H, double S, double L) ToHsl((int R, int G, int B) c)
    {
        double r = c.R / 255.0, g = c.G / 255.0, b = c.B / 255.0;
        var max = Math.Max(r, Math.Max(g, b));
        var min = Math.Min(r, Math.Min(g, b));
        var l = (max + min) / 2;
        if (max == min)
        {
            return (0, 0, l);
        }

        var d = max - min;
        var s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
        double h;
        if (max == r)
        {
            h = ((g - b) / d) + (g < b ? 6 : 0);
        }
        else if (max == g)
        {
            h = ((b - r) / d) + 2;
        }
        else
        {
            h = ((r - g) / d) + 4;
        }

        return (h / 6, s, l);
    }

    private static string FromHsl(double h, double s, double l)
    {
        l = Math.Min(1, Math.Max(0, l));
        double r, g, b;
        if (s == 0)
        {
            r = g = b = l;
        }
        else
        {
            var q = l < 0.5 ? l * (1 + s) : l + s - (l * s);
            var p = (2 * l) - q;
            r = HueToChannel(p, q, h + (1.0 / 3));
            g = HueToChannel(p, q, h);
            b = HueToChannel(p, q, h - (1.0 / 3));
        }

        return ToHex((RoundChannel(r), RoundChannel(g), RoundChannel(b)));
    }

    private static double HueToChannel(double p, double q, double t)
    {
        if (t < 0)
        {
            t += 1;
        }

        if (t > 1)
        {
            t -= 1;
        }

        if (t < 1.0 / 6)
        {
            return p + ((q - p) * 6 * t);
        }

        if (t < 0.5)
        {
            return q;
        }

        if (t < 2.0 / 3)
        {
            return p + ((q - p) * ((2.0 / 3) - t) * 6);
        }

        return p;
    }

    private static int RoundChannel(double value) => (int)Math.Floor((value * 255) + 0.5);

    private static string ToHex((int R, int G, int B) c) =>
        "#" + c.R.ToString("x2", CultureInfo.InvariantCulture) + c.G.ToString("x2", CultureInfo.InvariantCulture) + c.B.ToString("x2", CultureInfo.InvariantCulture);
}
