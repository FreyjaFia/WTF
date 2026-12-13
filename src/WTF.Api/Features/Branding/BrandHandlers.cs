using MediatR;
using Microsoft.EntityFrameworkCore;
using WTF.Api.Common.Catalog;
using WTF.Api.Common.Extensions;
using WTF.Api.Common.Tenancy;
using WTF.Api.Features.OrderLinks;
using WTF.Api.Services;
using WTF.Calculations.Branding;
using WTF.Calculations.Kitchen;
using WTF.Calculations.Orders;
using WTF.Domain.Data;
using WTF.Domain.Entities;
using WTF.Domain.Tenancy;

namespace WTF.Api.Features.Branding;

public record BrandDto(
    string ShopName,
    string? ShortName,
    string? Tagline,
    string? LogoUrl,
    string? Address,
    string? Phone,
    string? Email,
    string? ReceiptHeader,
    string? ReceiptFooter,
    string? RegistrationText,
    string? PrimaryColor,
    bool? SeniorPwdEnabled = null,
    bool? VatRegistered = null,
    bool? KitchenBoardEnabled = null,
    bool? KitchenAlertsEnabled = null,
    bool? KitchenPushChanges = null,
    int? KitchenTargetMinutes = null,
    int? VoidApprovalMode = null,
    int? VoidRequestExpiryMinutes = null,
    string? AccentColor = null,
    string? ThemeBase = null,
    string? LoginHeadline = null,
    string? FooterText = null,
    string? WebsiteUrl = null,
    int? BrandVersion = null,
    bool? LookEnabled = null,
    bool? ShowPoweredBy = null);

// What the public customer page may know: the look and the contact lines, nothing about the shop's setup.
public record PublicBrandDto(
    string ShopName,
    string? ShortName,
    string? Tagline,
    string? LogoUrl,
    string? Address,
    string? Phone,
    string? PrimaryColor,
    string? AccentColor = null,
    string? ThemeBase = null,
    string? LoginHeadline = null,
    string? FooterText = null,
    string? WebsiteUrl = null,
    int BrandVersion = 1,
    bool ShowPoweredBy = true);

public static class BrandDefaults
{
    public const string ProductName = "WTF";

    public static BrandDto For(string shopName) => new(shopName, null, null, null, null, null, null, null, null, null, null);

    public static BrandDto ToDto(TenantSetting s) => new(
        s.ShopName, s.ShortName, s.Tagline, s.LogoUrl, s.Address, s.Phone, s.Email, s.ReceiptHeader, s.ReceiptFooter,
        s.RegistrationText, s.PrimaryColor, s.SeniorPwdEnabled, s.VatRegistered, s.KitchenBoardEnabled,
        s.KitchenAlertsEnabled, s.KitchenPushChanges, s.KitchenTargetMinutes, s.VoidApprovalMode, s.VoidRequestExpiryMinutes,
        s.AccentColor, s.ThemeBase, s.LoginHeadline, s.FooterText, s.WebsiteUrl, s.BrandVersion);

    public static BrandDto WithPlan(BrandDto brand, IReadOnlySet<string> planFeatures) =>
        brand with { LookEnabled = BrandRules.HasBrandLook(planFeatures), ShowPoweredBy = BrandRules.ShowPoweredBy(planFeatures) };

    public static BrandDto WithAbsoluteLogo(BrandDto brand, IHttpContextAccessor http) =>
        brand with { LogoUrl = UrlExtensions.ToAbsoluteUrl(http, brand.LogoUrl) };

    public static PublicBrandDto ToPublic(BrandDto b)
    {
        var look = b.LookEnabled ?? false;
        return new PublicBrandDto(
            b.ShopName, b.ShortName, b.Tagline, b.LogoUrl, b.Address, b.Phone,
            look ? b.PrimaryColor : null,
            look ? b.AccentColor : null,
            look ? b.ThemeBase : null,
            look ? b.LoginHeadline : null,
            look ? b.FooterText : null,
            b.WebsiteUrl,
            b.BrandVersion ?? 1,
            b.ShowPoweredBy ?? true);
    }

    public static async Task<BrandDto> LoadAsync(WTFDbContext db, Guid tenantId, CancellationToken cancellationToken)
    {
        var settings = await db.TenantSettings.AsNoTracking().FirstOrDefaultAsync(s => s.TenantId == tenantId, cancellationToken);
        if (settings is not null)
        {
            return ToDto(settings);
        }

        var name = await db.Tenants.AsNoTracking().Where(t => t.Id == tenantId).Select(t => t.Name).FirstOrDefaultAsync(cancellationToken);
        return For(name ?? ProductName);
    }

    public static void Validate(BrandDto brand)
    {
        var name = brand.ShopName?.Trim() ?? string.Empty;
        if (name.Length is 0 or > 100)
        {
            throw new InvalidOperationException("Shop name is required (100 characters at most).");
        }

        CheckLength(brand.ShortName, 30, "Short name");
        CheckLength(brand.Tagline, 150, "Tagline");
        CheckLength(brand.Address, 300, "Address");
        CheckLength(brand.Phone, 40, "Phone");
        CheckLength(brand.Email, 150, "Email");
        CheckLength(brand.ReceiptHeader, 300, "Receipt header");
        CheckLength(brand.ReceiptFooter, 300, "Receipt footer");
        CheckLength(brand.RegistrationText, 150, "Registration text");

        if (brand.KitchenTargetMinutes is { } target && !KitchenSpeedRules.IsValidTarget(target))
        {
            throw new InvalidOperationException(
                $"Kitchen target time must be between {KitchenSpeedRules.MinTargetMinutes} and {KitchenSpeedRules.MaxTargetMinutes} minutes.");
        }

        if (brand.VoidApprovalMode is { } voidMode && !VoidApprovalRules.IsValidMode(voidMode))
        {
            throw new InvalidOperationException("Choose Off, Refunds, or Refunds and cancels.");
        }

        if (brand.VoidRequestExpiryMinutes is { } voidExpiry && (voidExpiry < VoidApprovalRules.MinExpiryMinutes || voidExpiry > VoidApprovalRules.MaxExpiryMinutes))
        {
            throw new InvalidOperationException($"Approval requests must wait between {VoidApprovalRules.MinExpiryMinutes} and {VoidApprovalRules.MaxExpiryMinutes} minutes.");
        }

        if (!string.IsNullOrWhiteSpace(brand.PrimaryColor))
        {
            var check = BrandPaletteRules.Check(brand.PrimaryColor);
            if (!check.IsValid)
            {
                throw new InvalidOperationException(check.Suggestion is null ? check.Problem! : $"{check.Problem} Try {check.Suggestion}.");
            }
        }

        if (!string.IsNullOrWhiteSpace(brand.AccentColor))
        {
            var check = BrandPaletteRules.CheckAccent(brand.AccentColor);
            if (!check.IsValid)
            {
                throw new InvalidOperationException(check.Suggestion is null ? check.Problem! : $"{check.Problem} Try {check.Suggestion}.");
            }
        }

        if (brand.ThemeBase is not null && !BrandRules.IsValidTheme(brand.ThemeBase))
        {
            throw new InvalidOperationException("Choose the Default or Cafe style.");
        }

        CheckLength(brand.LoginHeadline, 120, "Login headline");
        CheckLength(brand.FooterText, 200, "Footer text");
        if (!BrandRules.TryNormalizeWebsite(brand.WebsiteUrl, out _))
        {
            throw new InvalidOperationException("Website must be a web address like https://example.com.");
        }
    }

    public static async Task<TenantSetting> EnsureSettingsAsync(WTFDbContext db, Guid tenantId, CancellationToken cancellationToken)
    {
        var settings = await db.TenantSettings.FirstOrDefaultAsync(s => s.TenantId == tenantId, cancellationToken);
        if (settings is not null)
        {
            return settings;
        }

        var name = await db.Tenants.AsNoTracking().Where(t => t.Id == tenantId).Select(t => t.Name).FirstOrDefaultAsync(cancellationToken);
        settings = new TenantSetting
        {
            TenantId = tenantId,
            ShopName = name ?? ProductName,
            ThemeBase = BrandRules.ThemeLight,
            BrandVersion = 1,
            TimeZone = "Asia/Manila",
            CurrencySymbol = "\u20B1",
            CurrencyCode = "PHP",
            CurrencyDecimals = 2,
            KitchenAlertsEnabled = true,
            KitchenTargetMinutes = KitchenSpeedRules.DefaultTargetMinutes,
            VoidApprovalMode = VoidApprovalRules.ModeOff,
            VoidRequestExpiryMinutes = VoidApprovalRules.DefaultExpiryMinutes,
        };
        db.TenantSettings.Add(settings);
        return settings;
    }

    public static async Task SaveAsync(
        WTFDbContext db, Guid tenantId, BrandDto brand, CancellationToken cancellationToken, Guid? changedBy = null, bool includeLook = true)
    {
        Validate(brand);

        var settings = await EnsureSettingsAsync(db, tenantId, cancellationToken);

        settings.ShopName = brand.ShopName.Trim();
        settings.ShortName = Clean(brand.ShortName);
        settings.Tagline = Clean(brand.Tagline);
        settings.Address = Clean(brand.Address);
        settings.Phone = Clean(brand.Phone);
        settings.Email = Clean(brand.Email);
        settings.ReceiptHeader = Clean(brand.ReceiptHeader);
        settings.ReceiptFooter = Clean(brand.ReceiptFooter);
        settings.RegistrationText = Clean(brand.RegistrationText);
        BrandRules.TryNormalizeWebsite(brand.WebsiteUrl, out var website);
        settings.WebsiteUrl = website;
        if (includeLook)
        {
            ApplyLook(settings, brand);
        }

        settings.BrandVersion++;
        if (brand.SeniorPwdEnabled is { } seniorPwdEnabled)
        {
            settings.SeniorPwdEnabled = seniorPwdEnabled;
        }

        if (brand.VatRegistered is { } vatRegistered)
        {
            settings.VatRegistered = vatRegistered;
        }

        if (brand.KitchenBoardEnabled is { } kitchenBoardEnabled)
        {
            settings.KitchenBoardEnabled = kitchenBoardEnabled;
        }

        if (brand.KitchenAlertsEnabled is { } kitchenAlertsEnabled)
        {
            settings.KitchenAlertsEnabled = kitchenAlertsEnabled;
        }

        if (brand.KitchenPushChanges is { } kitchenPushChanges)
        {
            settings.KitchenPushChanges = kitchenPushChanges;
        }

        if (brand.KitchenTargetMinutes is { } kitchenTargetMinutes)
        {
            settings.KitchenTargetMinutes = kitchenTargetMinutes;
        }

        if (brand.VoidApprovalMode is { } voidApprovalMode)
        {
            settings.VoidApprovalMode = (byte)voidApprovalMode;
        }

        if (brand.VoidRequestExpiryMinutes is { } voidRequestExpiryMinutes)
        {
            settings.VoidRequestExpiryMinutes = voidRequestExpiryMinutes;
        }

        settings.UpdatedAt = DateTime.UtcNow;
        CatalogChangeRecorder.RecordTenantSettings(db, settings, changedBy);

        await db.SaveChangesAsync(cancellationToken);
    }

    public static void ApplyLook(TenantSetting settings, BrandDto brand)
    {
        settings.PrimaryColor = string.IsNullOrWhiteSpace(brand.PrimaryColor) ? null : brand.PrimaryColor.Trim().ToLowerInvariant();
        settings.AccentColor = string.IsNullOrWhiteSpace(brand.AccentColor) ? null : brand.AccentColor.Trim().ToLowerInvariant();
        settings.ThemeBase = brand.ThemeBase ?? settings.ThemeBase ?? BrandRules.ThemeLight;
        settings.LoginHeadline = Clean(brand.LoginHeadline);
        settings.FooterText = Clean(brand.FooterText);
    }

    private static string? Clean(string? value) => string.IsNullOrWhiteSpace(value) ? null : value.Trim();

    private static void CheckLength(string? value, int max, string label)
    {
        if (value is not null && value.Trim().Length > max)
        {
            throw new InvalidOperationException($"{label} is too long ({max} characters at most).");
        }
    }
}

public record GetBrandQuery : IRequest<BrandDto>;

public class GetBrandHandler(WTFDbContext db, ICurrentTenant currentTenant, IHttpContextAccessor http, ITenantFeatures tenantFeatures) : IRequestHandler<GetBrandQuery, BrandDto>
{
    public async Task<BrandDto> Handle(GetBrandQuery request, CancellationToken cancellationToken)
    {
        if (currentTenant.StampTenantId is not { } tenantId)
        {
            return BrandDefaults.WithAbsoluteLogo(BrandDefaults.For(BrandDefaults.ProductName), http);
        }

        var brand = BrandDefaults.WithPlan(
            await BrandDefaults.LoadAsync(db, tenantId, cancellationToken),
            (await tenantFeatures.GetAsync(db, tenantId, cancellationToken)).Features);
        return BrandDefaults.WithAbsoluteLogo(brand, http);
    }
}

public record UpdateBrandCommand(BrandDto Brand) : IRequest<BrandDto>;

public class UpdateBrandHandler(WTFDbContext db, ICurrentTenant currentTenant, Services.IAuditService audit, IHttpContextAccessor http, ITenantFeatures tenantFeatures) : IRequestHandler<UpdateBrandCommand, BrandDto>
{
    public async Task<BrandDto> Handle(UpdateBrandCommand request, CancellationToken cancellationToken)
    {
        var tenantId = currentTenant.StampTenantId ?? throw new InvalidOperationException("Sign in to a shop first.");
        var before = await BrandDefaults.LoadAsync(db, tenantId, cancellationToken);
        var features = (await tenantFeatures.GetAsync(db, tenantId, cancellationToken)).Features;

        Guid? changedBy = Guid.TryParse(http.HttpContext?.User.FindFirst(System.Security.Claims.ClaimTypes.NameIdentifier)?.Value, out var userId) ? userId : null;
        await BrandDefaults.SaveAsync(db, tenantId, request.Brand, cancellationToken, changedBy, includeLook: false);

        var after = BrandDefaults.WithPlan(await BrandDefaults.LoadAsync(db, tenantId, cancellationToken), features);
        // The kitchen switch is part of the shop's feature list, which is remembered for a few seconds.
        tenantFeatures.Forget(tenantId);
        await audit.LogAsync(
            Audit.Enums.AuditAction.ShopBrandUpdated,
            Audit.Enums.AuditEntityType.Shop,
            tenantId.ToString(),
            oldValues: before,
            newValues: after,
            cancellationToken: cancellationToken);

        return BrandDefaults.WithAbsoluteLogo(after, http);
    }
}

public record BrandLookBody(string? PrimaryColor, string? ThemeBase, string? LoginHeadline, string? FooterText);

public record UpdateBrandLookCommand(string? PrimaryColor, string? ThemeBase, string? LoginHeadline, string? FooterText) : IRequest<BrandDto>;

public class UpdateBrandLookHandler(WTFDbContext db, ICurrentTenant currentTenant, Services.IAuditService audit, IHttpContextAccessor http, ITenantFeatures tenantFeatures)
    : IRequestHandler<UpdateBrandLookCommand, BrandDto>
{
    public async Task<BrandDto> Handle(UpdateBrandLookCommand request, CancellationToken cancellationToken)
    {
        var tenantId = currentTenant.StampTenantId ?? throw new InvalidOperationException("Sign in to a shop first.");
        var features = (await tenantFeatures.GetAsync(db, tenantId, cancellationToken)).Features;
        var before = BrandDefaults.WithPlan(await BrandDefaults.LoadAsync(db, tenantId, cancellationToken), features);

        var incoming = before with
        {
            PrimaryColor = request.PrimaryColor,
            ThemeBase = request.ThemeBase ?? before.ThemeBase,
            LoginHeadline = request.LoginHeadline,
            FooterText = request.FooterText,
        };
        BrandDefaults.Validate(incoming);

        var settings = await BrandDefaults.EnsureSettingsAsync(db, tenantId, cancellationToken);
        BrandDefaults.ApplyLook(settings, incoming);
        settings.BrandVersion++;
        settings.UpdatedAt = DateTime.UtcNow;
        await db.SaveChangesAsync(cancellationToken);
        tenantFeatures.Forget(tenantId);

        var after = BrandDefaults.WithPlan(await BrandDefaults.LoadAsync(db, tenantId, cancellationToken), features);
        await audit.LogAsync(
            Audit.Enums.AuditAction.ShopBrandUpdated,
            Audit.Enums.AuditEntityType.Shop,
            tenantId.ToString(),
            oldValues: new { before.PrimaryColor, before.ThemeBase, before.LoginHeadline, before.FooterText },
            newValues: new { after.PrimaryColor, after.ThemeBase, after.LoginHeadline, after.FooterText },
            cancellationToken: cancellationToken);

        return BrandDefaults.WithAbsoluteLogo(after, http);
    }
}

public record WhiteLabelStatusDto(bool PoweredByHidden);

public record GetWhiteLabelStatusQuery : IRequest<WhiteLabelStatusDto>;

public class GetWhiteLabelStatusHandler(WTFDbContext db, ICurrentTenant currentTenant, ITenantFeatures tenantFeatures) : IRequestHandler<GetWhiteLabelStatusQuery, WhiteLabelStatusDto>
{
    public async Task<WhiteLabelStatusDto> Handle(GetWhiteLabelStatusQuery request, CancellationToken cancellationToken)
    {
        var tenantId = currentTenant.StampTenantId ?? throw new InvalidOperationException("Sign in to a shop first.");
        var features = (await tenantFeatures.GetAsync(db, tenantId, cancellationToken)).Features;
        return new WhiteLabelStatusDto(!BrandRules.ShowPoweredBy(features));
    }
}

public record GetPublicBrandQuery(string Token) : IRequest<PublicBrandDto?>;

public class GetPublicBrandHandler(WTFDbContext db, IHttpContextAccessor http, ITenantFeatures tenantFeatures) : IRequestHandler<GetPublicBrandQuery, PublicBrandDto?>
{
    public async Task<PublicBrandDto?> Handle(GetPublicBrandQuery request, CancellationToken cancellationToken)
    {
        var access = await OrderLinkAccess.ResolveAsync(db, request.Token, cancellationToken, tenantFeatures: tenantFeatures);
        if (access is null)
        {
            return null;
        }

        var features = (await tenantFeatures.GetAsync(db, access.Link.TenantId, cancellationToken)).Features;
        var brand = BrandDefaults.WithPlan(await BrandDefaults.LoadAsync(db, access.Link.TenantId, cancellationToken), features);
        return BrandDefaults.ToPublic(BrandDefaults.WithAbsoluteLogo(brand, http));
    }
}

public record UploadBrandLogoCommand(byte[] ImageData) : IRequest<BrandDto>;

public class UploadBrandLogoHandler(WTFDbContext db, ICurrentTenant currentTenant, IImageStorage imageStorage, IAuditService audit, IHttpContextAccessor http)
    : IRequestHandler<UploadBrandLogoCommand, BrandDto>
{
    public async Task<BrandDto> Handle(UploadBrandLogoCommand request, CancellationToken cancellationToken)
    {
        var tenantId = currentTenant.StampTenantId ?? throw new InvalidOperationException("Sign in to a shop first.");
        var processed = ImageUploads.Prepare(request.ImageData);

        var settings = await BrandDefaults.EnsureSettingsAsync(db, tenantId, cancellationToken);
        var oldUrl = settings.LogoUrl;

        settings.LogoUrl = await imageStorage.SaveAsync("brand", $"logo_{Guid.NewGuid():N}{processed.Extension}", processed.Data, cancellationToken);
        settings.UpdatedAt = DateTime.UtcNow;
        await db.SaveChangesAsync(cancellationToken);

        if (!string.IsNullOrWhiteSpace(oldUrl))
        {
            await imageStorage.DeleteAsync(oldUrl, cancellationToken);
        }

        await audit.LogAsync(Audit.Enums.AuditAction.ShopBrandUpdated, Audit.Enums.AuditEntityType.Shop, tenantId.ToString(), oldValues: null, newValues: new { Logo = "changed" }, cancellationToken: cancellationToken);

        return BrandDefaults.WithAbsoluteLogo(await BrandDefaults.LoadAsync(db, tenantId, cancellationToken), http);
    }
}

public record RemoveBrandLogoCommand : IRequest<BrandDto>;

public class RemoveBrandLogoHandler(WTFDbContext db, ICurrentTenant currentTenant, IImageStorage imageStorage, IAuditService audit, IHttpContextAccessor http)
    : IRequestHandler<RemoveBrandLogoCommand, BrandDto>
{
    public async Task<BrandDto> Handle(RemoveBrandLogoCommand request, CancellationToken cancellationToken)
    {
        var tenantId = currentTenant.StampTenantId ?? throw new InvalidOperationException("Sign in to a shop first.");
        var settings = await BrandDefaults.EnsureSettingsAsync(db, tenantId, cancellationToken);
        var oldUrl = settings.LogoUrl;

        settings.LogoUrl = null;
        settings.UpdatedAt = DateTime.UtcNow;
        await db.SaveChangesAsync(cancellationToken);

        if (!string.IsNullOrWhiteSpace(oldUrl))
        {
            await imageStorage.DeleteAsync(oldUrl, cancellationToken);
            await audit.LogAsync(Audit.Enums.AuditAction.ShopBrandUpdated, Audit.Enums.AuditEntityType.Shop, tenantId.ToString(), oldValues: new { Logo = "set" }, newValues: new { Logo = "removed" }, cancellationToken: cancellationToken);
        }

        return BrandDefaults.WithAbsoluteLogo(await BrandDefaults.LoadAsync(db, tenantId, cancellationToken), http);
    }
}
