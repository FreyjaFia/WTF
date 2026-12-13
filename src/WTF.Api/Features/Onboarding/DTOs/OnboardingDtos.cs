namespace WTF.Api.Features.Onboarding.DTOs;

public record OnboardingStepDto(string Key, bool Required, string State);

public record StarterPreviewDto(int CategoryCount, int ProductCount, List<string> SampleNames);

public record OnboardingDto(
    bool Visible,
    bool WizardCompleted,
    bool Dismissed,
    int Percent,
    bool IsComplete,
    string StarterMenu,
    int HiddenProductCount,
    StarterPreviewDto StarterPreview,
    List<OnboardingStepDto> Steps);

public record InvitePageDto(
    string ShopName,
    string OwnerFirstName,
    string Username,
    DateTime ExpiresAt,
    string? LogoUrl,
    string PrimaryColor,
    string? SupportContact);

public record InviteCreatedDto(string Token, DateTime ExpiresAt, string Username);

public record PlatformOnboardingRowDto(
    Guid TenantId,
    string Name,
    string Slug,
    string? PlanName,
    byte Status,
    string StatusName,
    DateTime CreatedAt,
    int Percent,
    bool WizardCompleted,
    string StarterMenu,
    bool ShopDetails,
    bool Menu,
    bool Staff,
    bool FirstOrder,
    DateTime? FirstOrderAt,
    double? DaysToFirstOrder,
    int DaysSinceCreated,
    bool Stuck,
    string InviteState,
    DateTime? InviteExpiresAt,
    string? OwnerUsername);
