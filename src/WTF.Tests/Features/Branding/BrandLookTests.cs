using WTF.Api.Features.Branding;

namespace WTF.Tests.Features.Branding;

public class BrandLookTests
{
    private static readonly IReadOnlySet<string> Starter = new HashSet<string> { "core" };
    private static readonly IReadOnlySet<string> Pro = new HashSet<string> { "core", "branding" };
    private static readonly IReadOnlySet<string> Business = new HashSet<string> { "core", "branding", "whitelabel" };

    private static BrandDto Stored() => BrandDefaults.For("Kapeng Tagpuan") with
    {
        PrimaryColor = "#0f766e",
        AccentColor = "#b45309",
        ThemeBase = "cafe",
        LoginHeadline = "Kape para sa buong barangay",
        FooterText = "Salamat po!",
        WebsiteUrl = "https://kapengtagpuan.ph",
        BrandVersion = 4,
    };

    [Fact]
    public void ThePublicBrand_OfAStarterShop_HidesTheLookButKeepsTheBasics()
    {
        var brand = BrandDefaults.ToPublic(BrandDefaults.WithPlan(Stored(), Starter));

        brand.ShopName.ShouldBe("Kapeng Tagpuan");
        brand.WebsiteUrl.ShouldBe("https://kapengtagpuan.ph");
        brand.PrimaryColor.ShouldBeNull();
        brand.AccentColor.ShouldBeNull();
        brand.ThemeBase.ShouldBeNull();
        brand.LoginHeadline.ShouldBeNull();
        brand.FooterText.ShouldBeNull();
        brand.ShowPoweredBy.ShouldBeTrue();
    }

    [Fact]
    public void ThePublicBrand_OfAProShop_ShowsTheLook_AndStillShowsPoweredBy()
    {
        var brand = BrandDefaults.ToPublic(BrandDefaults.WithPlan(Stored(), Pro));

        brand.PrimaryColor.ShouldBe("#0f766e");
        brand.ThemeBase.ShouldBe("cafe");
        brand.LoginHeadline.ShouldBe("Kape para sa buong barangay");
        brand.ShowPoweredBy.ShouldBeTrue();
    }

    [Fact]
    public void ThePublicBrand_OfABusinessShop_HidesPoweredBy()
    {
        BrandDefaults.ToPublic(BrandDefaults.WithPlan(Stored(), Business)).ShowPoweredBy.ShouldBeFalse();
    }

    [Fact]
    public void ThePublicBrand_HoldsOnlyTheFieldsTheCustomerPageMayKnow()
    {
        var allowed = new[]
        {
            "ShopName", "ShortName", "Tagline", "LogoUrl", "Address", "Phone", "PrimaryColor", "AccentColor", "ThemeBase",
            "LoginHeadline", "FooterText", "WebsiteUrl", "BrandVersion", "ShowPoweredBy",
        };

        typeof(PublicBrandDto).GetProperties().Select(p => p.Name).Order().ShouldBe(allowed.Order());
    }

    [Theory]
    [InlineData("#fafafa")]
    [InlineData("teal")]
    [InlineData("#fff")]
    public void Validate_RefusesAColourThatIsTooLightOrNotAColour(string color)
    {
        Should.Throw<InvalidOperationException>(() => BrandDefaults.Validate(Stored() with { PrimaryColor = color }));
    }

    [Fact]
    public void Validate_SuggestsAColourThatWorks()
    {
        var ex = Should.Throw<InvalidOperationException>(() => BrandDefaults.Validate(Stored() with { PrimaryColor = "#fde68a" }));

        ex.Message.ShouldContain("Try #");
    }

    [Fact]
    public void Validate_AllowsNoCustomColour_AndALightColourThatKeepsDarkText()
    {
        BrandDefaults.Validate(Stored() with { PrimaryColor = null, AccentColor = null });
        BrandDefaults.Validate(Stored() with { PrimaryColor = "#facc15" });
    }

    [Theory]
    [InlineData("javascript:alert(1)")]
    [InlineData("https://user:pass@shop.ph")]
    [InlineData("data:text/html,x")]
    public void Validate_RefusesAnUnsafeWebsite(string website)
    {
        Should.Throw<InvalidOperationException>(() => BrandDefaults.Validate(Stored() with { WebsiteUrl = website }));
    }

    [Fact]
    public void Validate_RefusesAnUnknownStyle_AndTextThatIsTooLong()
    {
        Should.Throw<InvalidOperationException>(() => BrandDefaults.Validate(Stored() with { ThemeBase = "dark" }));
        Should.Throw<InvalidOperationException>(() => BrandDefaults.Validate(Stored() with { LoginHeadline = new string('a', 121) }));
        Should.Throw<InvalidOperationException>(() => BrandDefaults.Validate(Stored() with { FooterText = new string('a', 201) }));
    }
}
