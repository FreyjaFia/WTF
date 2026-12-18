namespace WTF.Api.Features.Platform;

public static class PlatformActions
{
    public const string Login = "Login";
    public const string LoginFailed = "LoginFailed";
    public const string LoginLocked = "LoginLocked";
    public const string TenantCreated = "TenantCreated";
    public const string TenantSuspended = "TenantSuspended";
    public const string TenantResumed = "TenantResumed";
    public const string TenantCancelled = "TenantCancelled";
    public const string TenantExported = "TenantExported";
    public const string TenantDeleted = "TenantDeleted";
    public const string PasswordReset = "PasswordReset";
    public const string UserLocked = "UserLocked";
    public const string UserUnlocked = "UserUnlocked";
    public const string ImpersonationStarted = "ImpersonationStarted";
    public const string ImpersonatedAction = "ImpersonatedAction";
    public const string PlanCreated = "PlanCreated";
    public const string PlanUpdated = "PlanUpdated";
    public const string SubscriptionUpdated = "SubscriptionUpdated";
    public const string InvoiceCreated = "InvoiceCreated";
    public const string InvoicePaid = "InvoicePaid";
    public const string InvoiceVoided = "InvoiceVoided";
    public const string BrandUpdated = "BrandUpdated";
}
