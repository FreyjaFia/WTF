using MediatR;
using Microsoft.Data.SqlClient;
using Microsoft.EntityFrameworkCore;
using System.Security.Claims;
using WTF.Api.Common.Extensions;
using WTF.Api.Features.Onboarding.DTOs;
using WTF.Calculations.Onboarding;
using WTF.Domain.Data;
using WTF.Domain.Entities;
using WTF.Domain.Tenancy;

namespace WTF.Api.Features.Onboarding;

public record GetOnboardingQuery : IRequest<OnboardingDto>;

public record ApplyStarterMenuCommand(string Choice) : IRequest<OnboardingDto>;

public record PublishMenuCommand : IRequest<OnboardingDto>;

public record SkipOnboardingStepCommand(string Key) : IRequest<OnboardingDto>;

public record CompleteWizardCommand : IRequest<OnboardingDto>;

public record DismissOnboardingCommand(bool Dismissed) : IRequest<OnboardingDto>;

public class OnboardingHandlers(WTFDbContext db, ICurrentTenant currentTenant, IHttpContextAccessor http, IConfiguration config) :
    IRequestHandler<GetOnboardingQuery, OnboardingDto>,
    IRequestHandler<ApplyStarterMenuCommand, OnboardingDto>,
    IRequestHandler<PublishMenuCommand, OnboardingDto>,
    IRequestHandler<SkipOnboardingStepCommand, OnboardingDto>,
    IRequestHandler<CompleteWizardCommand, OnboardingDto>,
    IRequestHandler<DismissOnboardingCommand, OnboardingDto>
{
    public Task<OnboardingDto> Handle(GetOnboardingQuery request, CancellationToken cancellationToken) => LoadAsync(cancellationToken);

    public async Task<OnboardingDto> Handle(ApplyStarterMenuCommand request, CancellationToken cancellationToken)
    {
        var choice = request.Choice?.Trim().ToLowerInvariant();
        if (choice is not ("blank" or "coffee"))
        {
            throw new InvalidOperationException("Choose a blank menu or the coffee shop starter.");
        }

        var tenantId = TenantId();
        for (var attempt = 1; ; attempt++)
        {
            try
            {
                var row = await RowAsync(tenantId, cancellationToken);
                if (choice == "coffee")
                {
                    await TenantStarterMenu.ApplyAsync(db, tenantId, UserId(), cancellationToken);
                    row.StarterMenu = 2;
                }
                else if (row.StarterMenu == 0)
                {
                    row.StarterMenu = 1;
                }

                await db.SaveChangesAsync(cancellationToken);
                break;
            }
            catch (DbUpdateException ex) when (attempt < 5 && ex.InnerException is SqlException { Number: 2601 or 2627 })
            {
                // Category ids are handed out as the highest id plus one across all shops, so two shops applying the
                // starter at the same moment can pick the same id. Start over with fresh ids.
                db.ChangeTracker.Clear();
            }
        }

        return await LoadAsync(cancellationToken);
    }

    public async Task<OnboardingDto> Handle(PublishMenuCommand request, CancellationToken cancellationToken)
    {
        var tenantId = TenantId();
        var row = await RowAsync(tenantId, cancellationToken);
        await TenantStarterMenu.PublishAsync(db, tenantId, UserId(), cancellationToken);
        row.MenuPublishedAt = DateTime.UtcNow;
        await db.SaveChangesAsync(cancellationToken);
        return await LoadAsync(cancellationToken);
    }

    public async Task<OnboardingDto> Handle(SkipOnboardingStepCommand request, CancellationToken cancellationToken)
    {
        var key = request.Key?.Trim().ToLowerInvariant() ?? string.Empty;
        if (!OnboardingRules.IsKnownStep(key) || !OnboardingRules.CanSkip(key))
        {
            throw new InvalidOperationException("That step cannot be skipped.");
        }

        var row = await RowAsync(TenantId(), cancellationToken);
        var skipped = OnboardingFactsLoader.SkippedOf(row.DismissedSteps).ToList();
        if (!skipped.Contains(key))
        {
            skipped.Add(key);
        }

        row.DismissedSteps = string.Join(',', skipped);
        await db.SaveChangesAsync(cancellationToken);
        return await LoadAsync(cancellationToken);
    }

    public async Task<OnboardingDto> Handle(CompleteWizardCommand request, CancellationToken cancellationToken)
    {
        var row = await RowAsync(TenantId(), cancellationToken);
        row.WizardCompletedAt ??= DateTime.UtcNow;
        await db.SaveChangesAsync(cancellationToken);
        return await LoadAsync(cancellationToken);
    }

    public async Task<OnboardingDto> Handle(DismissOnboardingCommand request, CancellationToken cancellationToken)
    {
        var row = await RowAsync(TenantId(), cancellationToken);
        row.DismissedAt = request.Dismissed ? DateTime.UtcNow : null;
        await db.SaveChangesAsync(cancellationToken);
        return await LoadAsync(cancellationToken);
    }

    private Guid TenantId() => currentTenant.StampTenantId ?? throw new InvalidOperationException("Sign in to a shop first.");

    private Guid UserId() =>
        Guid.TryParse(http.HttpContext?.User.FindFirst(ClaimTypes.NameIdentifier)?.Value, out var id)
            ? id
            : throw new InvalidOperationException("Sign in first.");

    // A shop that was never given a row (made before the onboarding script) is finished, so asking for its row creates it finished.
    private async Task<TenantOnboarding> RowAsync(Guid tenantId, CancellationToken cancellationToken)
    {
        var row = await db.TenantOnboardings.FirstOrDefaultAsync(o => o.TenantId == tenantId, cancellationToken);
        if (row is not null)
        {
            return row;
        }

        var now = DateTime.UtcNow;
        row = new TenantOnboarding { TenantId = tenantId, StartedAt = now, WizardCompletedAt = now, DismissedAt = now };
        db.TenantOnboardings.Add(row);
        return row;
    }

    private async Task<OnboardingDto> LoadAsync(CancellationToken cancellationToken)
    {
        var tenantId = TenantId();
        var maxBranches = await Branches.BranchRules.MaxBranchesAsync(db, currentTenant, cancellationToken);
        var snapshot = await OnboardingFactsLoader.LoadAsync(db, tenantId, maxBranches, cancellationToken)
            ?? throw new InvalidOperationException("Shop not found.");

        var enabled = config.GetValue("Onboarding:WizardEnabled", true);
        var visible = enabled && snapshot.HasRow && snapshot.DismissedAt is null;

        return new OnboardingDto(
            visible,
            snapshot.WizardCompletedAt is not null || !snapshot.HasRow,
            snapshot.DismissedAt is not null,
            snapshot.Progress.Percent,
            snapshot.Progress.IsComplete,
            OnboardingFactsLoader.StarterMenuName(snapshot.StarterMenu),
            snapshot.HiddenProductCount,
            TenantStarterMenu.Preview(),
            [.. snapshot.Progress.Steps.Select(s => new OnboardingStepDto(s.Key, s.Required, OnboardingFactsLoader.StateName(s.State)))]);
    }
}
