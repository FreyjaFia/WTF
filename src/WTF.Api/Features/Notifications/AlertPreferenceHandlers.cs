using MediatR;
using Microsoft.EntityFrameworkCore;
using WTF.Api.Common.Auth.Permissions;
using WTF.Api.Common.Extensions;
using WTF.Domain.Data;
using WTF.Domain.Entities;

namespace WTF.Api.Features.Notifications;

public record AlertGroupDto(string Key, string Label, string Description, bool CanMute, bool Muted);

public record GetAlertGroupsQuery : IRequest<List<AlertGroupDto>>;

public record SetAlertGroupMutedCommand(string Group, bool Muted) : IRequest<List<AlertGroupDto>>;

// The Alerts page lists only the groups the person's permissions can ever send them something in.
public class GetAlertGroupsHandler(WTFDbContext db, IHttpContextAccessor httpContextAccessor)
    : IRequestHandler<GetAlertGroupsQuery, List<AlertGroupDto>>
{
    public Task<List<AlertGroupDto>> Handle(GetAlertGroupsQuery request, CancellationToken cancellationToken) =>
        AlertGroups.ForAsync(db, httpContextAccessor, cancellationToken);
}

public class SetAlertGroupMutedHandler(WTFDbContext db, IHttpContextAccessor httpContextAccessor)
    : IRequestHandler<SetAlertGroupMutedCommand, List<AlertGroupDto>>
{
    public async Task<List<AlertGroupDto>> Handle(SetAlertGroupMutedCommand request, CancellationToken cancellationToken)
    {
        var user = httpContextAccessor.HttpContext!.User;
        var userId = user.GetUserId();
        var group = NotificationGroups.VisibleTo(PermissionChecks.ForPrincipal(user))
            .FirstOrDefault(g => g.Key == request.Group && g.CanMute)
            ?? throw new InvalidOperationException("That alert group cannot be muted.");

        var existing = await db.UserNotificationMutes.FirstOrDefaultAsync(m => m.UserId == userId && m.GroupKey == group.Key, cancellationToken);
        if (request.Muted && existing is null)
        {
            db.UserNotificationMutes.Add(new UserNotificationMute { UserId = userId, GroupKey = group.Key, CreatedAt = DateTime.UtcNow });
        }
        else if (!request.Muted && existing is not null)
        {
            db.UserNotificationMutes.Remove(existing);
        }

        await db.SaveChangesAsync(cancellationToken);
        return await AlertGroups.ForAsync(db, httpContextAccessor, cancellationToken);
    }
}

internal static class AlertGroups
{
    public static async Task<List<AlertGroupDto>> ForAsync(WTFDbContext db, IHttpContextAccessor httpContextAccessor, CancellationToken cancellationToken)
    {
        var user = httpContextAccessor.HttpContext!.User;
        var userId = user.GetUserId();
        var muted = await db.UserNotificationMutes
            .AsNoTracking()
            .Where(m => m.UserId == userId)
            .Select(m => m.GroupKey)
            .ToListAsync(cancellationToken);

        return [.. NotificationGroups.VisibleTo(PermissionChecks.ForPrincipal(user))
            .Select(g => new AlertGroupDto(g.Key, g.Label, g.Description, g.CanMute, g.CanMute && muted.Contains(g.Key)))];
    }
}
