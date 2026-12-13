using Microsoft.EntityFrameworkCore;
using WTF.Api.Common.Tenancy;
using WTF.Api.Features.OrderLinks;
using WTF.Api.Features.Users.Enums;
using WTF.Calculations.Onboarding;
using WTF.Calculations.Sales;
using WTF.Domain.Data;

namespace WTF.Api.Features.Onboarding;

public sealed record OnboardingSnapshot(
    OnboardingProgress Progress,
    int HiddenProductCount,
    DateTime? FirstOrderAt,
    DateTime StartedAt,
    DateTime? WizardCompletedAt,
    DateTime? DismissedAt,
    byte StarterMenu,
    bool HasRow);

// Reads what a shop really has, for one shop, with the tenant filter off and the shop id spelled out in every query, so the
// shop screens and the platform list use the same answers.
public static class OnboardingFactsLoader
{
    public static string[] SkippedOf(string? list) =>
        string.IsNullOrWhiteSpace(list) ? [] : list.Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries);

    public static async Task<OnboardingSnapshot?> LoadAsync(WTFDbContext db, Guid tenantId, int? maxBranches, CancellationToken cancellationToken)
    {
        var row = await db.TenantOnboardings.IgnoreQueryFilters().AsNoTracking()
            .FirstOrDefaultAsync(o => o.TenantId == tenantId, cancellationToken);

        var settings = await db.TenantSettings.IgnoreQueryFilters().AsNoTracking()
            .Where(s => s.TenantId == tenantId)
            .Select(s => new { s.Phone, s.Address, s.LogoUrl })
            .FirstOrDefaultAsync(cancellationToken);

        var activeProducts = await db.Products.IgnoreQueryFilters().AsNoTracking()
            .CountAsync(p => p.TenantId == tenantId && p.IsActive && !p.IsAddOn, cancellationToken);
        var hiddenStarters = await db.Products.IgnoreQueryFilters().AsNoTracking()
            .CountAsync(p => p.TenantId == tenantId && !p.IsActive && p.TemplateKey != null, cancellationToken);

        var staff = await db.Users.IgnoreQueryFilters().AsNoTracking()
            .CountAsync(u => u.TenantId == tenantId && u.IsActive && u.RoleId != (int)UserRoleEnum.Owner
                && !u.Username.StartsWith(SubmitPublicOrderHandler.SystemUsernamePrefix), cancellationToken);

        var sales = db.Orders.IgnoreQueryFilters().AsNoTracking()
            .Where(o => o.TenantId == tenantId && o.StatusId == OrderStatuses.Completed);
        var completed = await sales.CountAsync(cancellationToken);
        var firstOrderAt = completed == 0 ? null : await sales.MinAsync(o => (DateTime?)o.CreatedAt, cancellationToken);

        var branches = await db.Branches.IgnoreQueryFilters().AsNoTracking()
            .CountAsync(b => b.TenantId == tenantId && b.IsActive, cancellationToken);

        var facts = new OnboardingFacts(
            !string.IsNullOrWhiteSpace(settings?.Phone) && !string.IsNullOrWhiteSpace(settings?.Address),
            activeProducts,
            staff,
            completed,
            !string.IsNullOrWhiteSpace(settings?.LogoUrl),
            maxBranches is null || maxBranches > 1,
            branches,
            SkippedOf(row?.DismissedSteps));

        return new OnboardingSnapshot(
            OnboardingRules.Evaluate(facts),
            hiddenStarters,
            firstOrderAt,
            row?.StartedAt ?? DateTime.UtcNow,
            row?.WizardCompletedAt,
            row?.DismissedAt,
            row?.StarterMenu ?? 0,
            row is not null);
    }

    public static string StarterMenuName(byte value) => value switch
    {
        1 => "blank",
        2 => "coffee",
        _ => "none"
    };

    public static string StateName(OnboardingStepState state) => state switch
    {
        OnboardingStepState.Done => "done",
        OnboardingStepState.Skipped => "skipped",
        _ => "todo"
    };
}
