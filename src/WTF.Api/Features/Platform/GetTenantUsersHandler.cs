using MediatR;
using Microsoft.EntityFrameworkCore;
using WTF.Api.Features.Auth;
using WTF.Calculations.Security;
using WTF.Domain.Data;

namespace WTF.Api.Features.Platform;

public record GetTenantUsersQuery(Guid TenantId) : IRequest<List<PlatformTenantUserDto>>;

public class GetTenantUsersHandler(WTFDbContext db, ILoginThrottle throttle) : IRequestHandler<GetTenantUsersQuery, List<PlatformTenantUserDto>>
{
    public async Task<List<PlatformTenantUserDto>> Handle(GetTenantUsersQuery request, CancellationToken cancellationToken)
    {
        if (!await db.Tenants.AnyAsync(t => t.Id == request.TenantId, cancellationToken))
        {
            throw new KeyNotFoundException("Shop not found.");
        }

        var users = await db.Users.IgnoreQueryFilters().AsNoTracking()
            .Where(u => u.TenantId == request.TenantId && !u.Username.StartsWith("customer-link"))
            .OrderBy(u => u.Username)
            .Select(u => new { u.Id, u.Username, u.FirstName, u.LastName, Role = u.Role.Name, u.IsActive, u.PlatformLockedAt, u.PlatformLockReason })
            .ToListAsync(cancellationToken);

        var autoLocks = await throttle.LockedAsync(cancellationToken);

        return [.. users.Select(u => new PlatformTenantUserDto(
            u.Id,
            u.Username,
            u.FirstName,
            u.LastName,
            u.Role,
            u.IsActive,
            u.PlatformLockedAt is not null,
            u.PlatformLockReason,
            autoLocks.TryGetValue(LoginLockoutRules.KeyFor(u.Username), out var until) ? until : null))];
    }
}
