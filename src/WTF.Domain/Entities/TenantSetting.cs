using System;
using System.Collections.Generic;

namespace WTF.Domain.Entities;

public partial class TenantSetting
{
    public Guid TenantId { get; set; }

    public string ShopName { get; set; } = null!;

    public string? ShortName { get; set; }

    public string? Tagline { get; set; }

    public string? LogoUrl { get; set; }

    public string? Address { get; set; }

    public string? Phone { get; set; }

    public string? Email { get; set; }

    public string? ReceiptHeader { get; set; }

    public string? ReceiptFooter { get; set; }

    public string? RegistrationText { get; set; }

    public string? PrimaryColor { get; set; }

    public string TimeZone { get; set; } = null!;

    public string CurrencySymbol { get; set; } = null!;

    public string CurrencyCode { get; set; } = null!;

    public int CurrencyDecimals { get; set; }

    public DateTime? UpdatedAt { get; set; }

    public bool SeniorPwdEnabled { get; set; }

    public bool VatRegistered { get; set; }

    public bool KitchenBoardEnabled { get; set; }

    public bool KitchenAlertsEnabled { get; set; }

    public bool KitchenPushChanges { get; set; }

    public int KitchenTargetMinutes { get; set; }

    public byte VoidApprovalMode { get; set; }

    public int VoidRequestExpiryMinutes { get; set; }

    public string? AccentColor { get; set; }

    public string ThemeBase { get; set; } = null!;

    public string? LoginHeadline { get; set; }

    public string? FooterText { get; set; }

    public string? WebsiteUrl { get; set; }

    public int BrandVersion { get; set; }

    public virtual Tenant Tenant { get; set; } = null!;
}
