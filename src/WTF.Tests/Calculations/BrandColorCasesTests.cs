using System.Text.Json;
using WTF.Calculations.Branding;

namespace WTF.Tests.Calculations;

// The brand colour, accent and website cases in calculation-cases.json, the same ones brand-colors.spec.ts runs.
public class BrandColorCasesTests
{
    private sealed record PaletteExpected(
        string Brand, string BrandHover, string BrandInk, string BrandInkHover, string BrandOn, string BrandTint,
        string BrandTintInk, string FocusRing, string? Accent, string? AccentOn);

    private sealed record PaletteCase(string Name, string Primary, string? Accent, PaletteExpected Expected);

    private sealed record CheckExpected(bool IsValid, string? Problem, string? Suggestion);

    private sealed record CheckCase(string Name, string? Value, CheckExpected Expected);

    private sealed record WebsiteExpected(bool Ok, string? Value);

    private sealed record WebsiteCase(string Name, string? Value, WebsiteExpected Expected);

    private sealed record Cases(List<PaletteCase> BrandPalette, List<CheckCase> ColorCheck, List<CheckCase> AccentCheck, List<WebsiteCase> WebsiteUrl);

    private static readonly Lazy<Cases> Loaded = new(() => JsonSerializer.Deserialize<Cases>(
        File.ReadAllText(Path.Combine(AppContext.BaseDirectory, "Calculations", "calculation-cases.json")),
        new JsonSerializerOptions { PropertyNameCaseInsensitive = true })!);

    public static IEnumerable<object[]> PaletteNames() => Loaded.Value.BrandPalette.Select(c => new object[] { c.Name });

    public static IEnumerable<object[]> ColorCheckNames() => Loaded.Value.ColorCheck.Select(c => new object[] { c.Name });

    public static IEnumerable<object[]> AccentCheckNames() => Loaded.Value.AccentCheck.Select(c => new object[] { c.Name });

    public static IEnumerable<object[]> WebsiteNames() => Loaded.Value.WebsiteUrl.Select(c => new object[] { c.Name });

    [Theory]
    [MemberData(nameof(PaletteNames))]
    public void DerivePalette_MatchesTheSharedCase(string name)
    {
        var c = Loaded.Value.BrandPalette.Single(x => x.Name == name);

        var palette = BrandPaletteRules.Derive(c.Primary, c.Accent);

        palette.Brand.ShouldBe(c.Expected.Brand);
        palette.BrandHover.ShouldBe(c.Expected.BrandHover);
        palette.BrandInk.ShouldBe(c.Expected.BrandInk);
        palette.BrandInkHover.ShouldBe(c.Expected.BrandInkHover);
        palette.BrandOn.ShouldBe(c.Expected.BrandOn);
        palette.BrandTint.ShouldBe(c.Expected.BrandTint);
        palette.BrandTintInk.ShouldBe(c.Expected.BrandTintInk);
        palette.FocusRing.ShouldBe(c.Expected.FocusRing);
        palette.Accent.ShouldBe(c.Expected.Accent);
        palette.AccentOn.ShouldBe(c.Expected.AccentOn);
    }

    [Theory]
    [MemberData(nameof(PaletteNames))]
    public void DerivePalette_NeverReturnsAPairBelowTheLimits(string name)
    {
        var c = Loaded.Value.BrandPalette.Single(x => x.Name == name);

        var p = BrandPaletteRules.Derive(c.Primary, c.Accent);

        BrandPaletteRules.Contrast(p.Brand, p.BrandOn).ShouldBeGreaterThanOrEqualTo(BrandPaletteRules.MinimumTextContrast);
        BrandPaletteRules.Contrast(p.BrandInk, BrandPaletteRules.DarkestSurface).ShouldBeGreaterThanOrEqualTo(BrandPaletteRules.MinimumTextContrast);
        BrandPaletteRules.Contrast(p.BrandTintInk, p.BrandTint).ShouldBeGreaterThanOrEqualTo(BrandPaletteRules.MinimumTextContrast);
        BrandPaletteRules.Contrast(p.FocusRing, BrandPaletteRules.DarkestSurface).ShouldBeGreaterThanOrEqualTo(BrandPaletteRules.MinimumMarkContrast);
    }

    [Theory]
    [MemberData(nameof(ColorCheckNames))]
    public void CheckColor_MatchesTheSharedCase(string name)
    {
        var c = Loaded.Value.ColorCheck.Single(x => x.Name == name);

        var result = BrandPaletteRules.Check(c.Value);

        result.ShouldBe(new ColorCheck(c.Expected.IsValid, c.Expected.Problem, c.Expected.Suggestion));
    }

    [Theory]
    [MemberData(nameof(AccentCheckNames))]
    public void CheckAccent_MatchesTheSharedCase(string name)
    {
        var c = Loaded.Value.AccentCheck.Single(x => x.Name == name);

        var result = BrandPaletteRules.CheckAccent(c.Value);

        result.ShouldBe(new ColorCheck(c.Expected.IsValid, c.Expected.Problem, c.Expected.Suggestion));
    }

    [Theory]
    [MemberData(nameof(WebsiteNames))]
    public void NormalizeWebsite_MatchesTheSharedCase(string name)
    {
        var c = Loaded.Value.WebsiteUrl.Single(x => x.Name == name);

        var ok = BrandRules.TryNormalizeWebsite(c.Value, out var normalized);

        ok.ShouldBe(c.Expected.Ok);
        normalized.ShouldBe(c.Expected.Value);
    }

    [Fact]
    public void ShowPoweredBy_IsOffOnlyWithTheWhiteLabelFeature()
    {
        BrandRules.ShowPoweredBy(new HashSet<string> { "core", "branding" }).ShouldBeTrue();
        BrandRules.ShowPoweredBy(new HashSet<string> { "core", "branding", "whitelabel" }).ShouldBeFalse();
    }
}
