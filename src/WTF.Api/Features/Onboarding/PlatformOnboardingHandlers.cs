using MediatR;
using Microsoft.EntityFrameworkCore;
using WTF.Api.Features.Onboarding.DTOs;
using WTF.Api.Features.Platform;
using WTF.Calculations.Onboarding;
using WTF.Domain.Data;

namespace WTF.Api.Features.Onboarding;

public record GetPlatformOnboardingQuery(Guid? TenantId = null) : IRequest<List<PlatformOnboardingRowDto>>;

public class GetPlatformOnboardingHandler(WTFDbContext db) : IRequestHandler<GetPlatformOnboardingQuery, List<PlatformOnboardingRowDto>>
{
    public async Task<List<PlatformOnboardingRowDto>> Handle(GetPlatformOnboardingQuery request, CancellationToken cancellationToken)
    {
        var tenants = await db.Tenants.AsNoTracking()
            .Where(t => request.TenantId == null || t.Id == request.TenantId)
            .OrderByDescending(t => t.CreatedAt).ToListAsync(cancellationToken);
        var subs = await db.TenantSubscriptions.AsNoTracking().Include(s => s.Plan).ToDictionaryAsync(s => s.TenantId, cancellationToken);
        var invites = (await db.OwnerInvites.IgnoreQueryFilters().AsNoTracking().ToListAsync(cancellationToken))
            .GroupBy(i => i.TenantId).ToDictionary(g => g.Key, g => g.OrderByDescending(i => i.CreatedAt).First());
        var owners = (await db.Users.IgnoreQueryFilters().AsNoTracking()
            .Where(u => u.RoleId == (int)Users.Enums.UserRoleEnum.Owner && u.IsActive).ToListAsync(cancellationToken))
            .GroupBy(u => u.TenantId).ToDictionary(g => g.Key, g => g.OrderBy(u => u.CreatedAt).First().Username);

        var now = DateTime.UtcNow;
        var rows = new List<PlatformOnboardingRowDto>();
        foreach (var tenant in tenants)
        {
            subs.TryGetValue(tenant.Id, out var sub);
            var snapshot = await OnboardingFactsLoader.LoadAsync(db, tenant.Id, sub?.Plan.MaxBranches, cancellationToken);
            if (snapshot is null)
            {
                continue;
            }

            var states = snapshot.Progress.Steps.ToDictionary(s => s.Key, s => s.State);
            invites.TryGetValue(tenant.Id, out var invite);
            var inviteState = OwnerInviteService.StateOf(invite, now);
            rows.Add(new PlatformOnboardingRowDto(
                tenant.Id,
                tenant.Name,
                tenant.Slug,
                sub?.Plan.Name,
                tenant.Status,
                PlatformTenantNames.StatusName(tenant.Status),
                tenant.CreatedAt,
                snapshot.HasRow ? snapshot.Progress.Percent : 100,
                snapshot.WizardCompletedAt is not null || !snapshot.HasRow,
                OnboardingFactsLoader.StarterMenuName(snapshot.StarterMenu),
                states[OnboardingRules.ShopDetails] == OnboardingStepState.Done,
                states[OnboardingRules.Menu] == OnboardingStepState.Done,
                states[OnboardingRules.Staff] == OnboardingStepState.Done,
                states[OnboardingRules.FirstOrder] == OnboardingStepState.Done,
                snapshot.FirstOrderAt,
                OnboardingRules.DaysToFirstOrder(tenant.CreatedAt, snapshot.FirstOrderAt),
                (int)(now - tenant.CreatedAt).TotalDays,
                snapshot.HasRow && OnboardingRules.IsStuck(tenant.CreatedAt, snapshot.FirstOrderAt, now),
                inviteState,
                inviteState == OwnerInviteService.Open ? invite!.ExpiresAt : null,
                owners.GetValueOrDefault(tenant.Id)));
        }

        return rows;
    }
}
