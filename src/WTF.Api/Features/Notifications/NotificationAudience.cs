using Microsoft.EntityFrameworkCore;
using WTF.Api.Common.Auth.Permissions;
using WTF.Api.Common.Tenancy;
using WTF.Api.Features.Branches.Enums;
using WTF.Calculations.Subscriptions;
using WTF.Domain.Data;

namespace WTF.Api.Features.Notifications;

public sealed record AudienceRequest(
    string Permission,
    Guid? BranchId = null,
    Guid? ExceptUserId = null,
    IReadOnlyCollection<Guid>? OnlyUsers = null,
    string? MuteGroup = null);

public sealed record AudienceMember(Guid UserId, bool SeesPrices);

public interface INotificationAudience
{
    Task<List<AudienceMember>> ForAsync(AudienceRequest request, CancellationToken cancellationToken);

    Task<List<Guid>> UserIdsAsync(AudienceRequest request, CancellationToken cancellationToken);

    Task<HashSet<Guid>> MutedAsync(IReadOnlyCollection<Guid> userIds, string group, CancellationToken cancellationToken);
}

// The one answer to "who is told about this": active people of the shop who hold the permission (the way the API policies
// resolve it: their role, then the shop's plan), who work in the branch, who are not the actor and who did not mute the
// group. Every kind of notification asks here, and nothing else builds its own list of recipients.
public sealed class NotificationAudience(WTFDbContext db) : INotificationAudience
{
    private const string PriceKey = "orders.read";

    public async Task<List<AudienceMember>> ForAsync(AudienceRequest request, CancellationToken cancellationToken)
    {
        var all = (byte)BranchScopeEnum.All;
        var branchId = request.BranchId;
        var except = request.ExceptUserId;
        var query = db.Users.AsNoTracking().Where(u => u.IsActive);
        if (request.OnlyUsers is { } only)
        {
            query = query.Where(u => only.Contains(u.Id));
        }

        var candidates = await query
            .Where(u => branchId == null || u.BranchScope == all || db.UserBranches.Any(ub => ub.UserId == u.Id && ub.BranchId == branchId))
            .Where(u => except == null || u.Id != except)
            .Select(u => new { u.Id, u.RoleId })
            .ToListAsync(cancellationToken);
        if (candidates.Count == 0)
        {
            return [];
        }

        var keysByRole = await KeysByRoleAsync(candidates.Select(c => c.RoleId).Distinct().ToList(), cancellationToken);

        var members = candidates
            .Where(c => keysByRole.TryGetValue(c.RoleId, out var keys) && keys.Contains(request.Permission))
            .Select(c => new AudienceMember(c.Id, keysByRole[c.RoleId].Contains(PriceKey)))
            .ToList();

        if (request.MuteGroup is { } group && NotificationGroups.IsMutable(group) && members.Count > 0)
        {
            var muted = await MutedAsync(members.Select(m => m.UserId).ToList(), group, cancellationToken);
            members = [.. members.Where(m => !muted.Contains(m.UserId))];
        }

        return members;
    }

    public async Task<List<Guid>> UserIdsAsync(AudienceRequest request, CancellationToken cancellationToken) =>
        [.. (await ForAsync(request, cancellationToken)).Select(m => m.UserId)];

    public async Task<HashSet<Guid>> MutedAsync(IReadOnlyCollection<Guid> userIds, string group, CancellationToken cancellationToken)
    {
        if (userIds.Count == 0 || !NotificationGroups.IsMutable(group))
        {
            return [];
        }

        var muted = await db.UserNotificationMutes
            .AsNoTracking()
            .Where(m => m.GroupKey == group && userIds.Contains(m.UserId))
            .Select(m => m.UserId)
            .ToListAsync(cancellationToken);
        return [.. muted];
    }

    private async Task<Dictionary<int, HashSet<string>>> KeysByRoleAsync(List<int> roleIds, CancellationToken cancellationToken)
    {
        var roles = await db.UserRoles
            .AsNoTracking()
            .Where(r => roleIds.Contains(r.Id))
            .Select(r => new { r.Id, r.Name, IsSystem = r.TenantId == null })
            .ToListAsync(cancellationToken);

        var customIds = roles.Where(r => !(r.IsSystem && SystemRolePermissions.Bundles.ContainsKey(r.Name))).Select(r => r.Id).ToList();
        var stored = customIds.Count == 0
            ? []
            : await db.RolePermissions
                .AsNoTracking()
                .Where(p => customIds.Contains(p.RoleId))
                .Select(p => new { p.RoleId, p.PermissionKey })
                .ToListAsync(cancellationToken);

        var planFeatures = await PlanFeaturesAsync(cancellationToken);
        var result = new Dictionary<int, HashSet<string>>();
        foreach (var role in roles)
        {
            IEnumerable<string> keys = role.IsSystem && SystemRolePermissions.Bundles.TryGetValue(role.Name, out var bundle)
                ? bundle
                : PermissionRules.Normalize(stored.Where(p => p.RoleId == role.Id).Select(p => p.PermissionKey));

            result[role.Id] = [.. keys.Where(k => planFeatures is null || PlanFeatures.IsAllowed(PermissionCatalog.FeatureOf(k), planFeatures))];
        }

        return result;
    }

    // The same rule as the request pipeline: a database that does not filter by shop (unit tests) has no plan to read.
    private async Task<IReadOnlySet<string>?> PlanFeaturesAsync(CancellationToken cancellationToken)
    {
        if (db.StampTenantId is not { } tenantId)
        {
            return db.TenantFilterEnabled ? PlanFeatures.Parse(null) : null;
        }

        // Straight from the database: a send is rare next to requests, and a plan change then counts at once.
        return (await TenantPlanLookup.LoadAsync(db, tenantId, cancellationToken)).Features;
    }
}
