using MediatR;
using Microsoft.EntityFrameworkCore;
using WTF.Api.Common.Extensions;
using WTF.Api.Features.Notifications.DTOs;
using WTF.Domain.Data;

namespace WTF.Api.Features.Notifications;

public record GetNotificationsQuery(string? Kind = null, bool UnreadOnly = false, int Page = 1, int PageSize = 25)
    : IRequest<NotificationListDto>;

public record GetNotificationCountsQuery : IRequest<NotificationCountsDto>;

public record MarkNotificationsReadCommand(List<Guid>? Ids = null, string? Kind = null, string? Path = null) : IRequest<NotificationCountsDto>;

public static class NotificationCounts
{
    public static async Task<NotificationCountsDto> ForAsync(WTFDbContext db, Guid userId, CancellationToken cancellationToken)
    {
        var byKind = await db.Notifications
            .AsNoTracking()
            .Where(n => n.UserId == userId && n.ReadAt == null)
            .GroupBy(n => n.Kind)
            .Select(g => new { Kind = g.Key, Count = g.Count() })
            .ToListAsync(cancellationToken);

        return new NotificationCountsDto(byKind.Sum(k => k.Count), byKind.ToDictionary(k => k.Kind, k => k.Count));
    }
}

public class GetNotificationsHandler(WTFDbContext db, IHttpContextAccessor httpContextAccessor)
    : IRequestHandler<GetNotificationsQuery, NotificationListDto>
{
    private const int MaxPageSize = 100;

    public async Task<NotificationListDto> Handle(GetNotificationsQuery request, CancellationToken cancellationToken)
    {
        var userId = httpContextAccessor.HttpContext!.User.GetUserId();
        var page = Math.Max(1, request.Page);
        var pageSize = Math.Clamp(request.PageSize, 1, MaxPageSize);

        var mine = db.Notifications.AsNoTracking().Where(n => n.UserId == userId);
        var shown = string.IsNullOrWhiteSpace(request.Kind) ? mine : mine.Where(n => n.Kind == request.Kind);
        if (request.UnreadOnly)
        {
            shown = shown.Where(n => n.ReadAt == null);
        }

        var total = await shown.CountAsync(cancellationToken);
        var rows = await shown
            .OrderByDescending(n => n.CreatedAt)
            .ThenByDescending(n => n.Id)
            .Skip((page - 1) * pageSize)
            .Take(pageSize)
            .Select(n => new
            {
                n.Id,
                n.Kind,
                n.Severity,
                n.Title,
                n.Body,
                n.Path,
                n.SubjectId,
                n.CreatedAt,
                IsRead = n.ReadAt != null,
                n.ReminderCount,
                n.BranchId
            })
            .ToListAsync(cancellationToken);

        var branchByOrder = await BranchesOfOrdersAsync(rows.Where(n => n.BranchId == null && NotificationKinds.OrderSubjects.Contains(n.Kind) && n.SubjectId != null).Select(n => n.SubjectId!.Value).Distinct().ToList(), cancellationToken);

        var counts = await NotificationCounts.ForAsync(db, userId, cancellationToken);
        return new NotificationListDto(
            rows.Select(n => new NotificationDto(
                n.Id, n.Kind, SeverityName(n.Severity), n.Title, n.Body, n.Path, n.SubjectId, n.CreatedAt, n.IsRead, n.ReminderCount,
                BranchFor(n.BranchId, n.SubjectId, branchByOrder))).ToList(),
            total,
            counts.UnreadCount,
            counts.UnreadByKind);
    }

    // The branch of a row is its own column; older order rows fall back to the order. A branch the person may not use is never returned, so a
    // row cannot be used to learn that a branch exists.
    private Guid? BranchFor(Guid? branchId, Guid? subjectId, Dictionary<Guid, Guid> branchByOrder)
    {
        var candidate = branchId ?? (subjectId is { } subject && branchByOrder.TryGetValue(subject, out var orderBranch) ? orderBranch : (Guid?)null);
        return candidate is { } id && (!db.BranchFilterEnabled || db.AllowedBranchIds.Contains(id)) ? id : null;
    }

    // A row about an order says which branch the order is in, so the app can switch there before opening it. Only branches the person may use are named.
    private async Task<Dictionary<Guid, Guid>> BranchesOfOrdersAsync(List<Guid> orderIds, CancellationToken cancellationToken)
    {
        if (orderIds.Count == 0)
        {
            return [];
        }

        var filterByBranch = db.BranchFilterEnabled;
        var allowedBranchIds = db.AllowedBranchIds.ToList();
        return await db.Orders
            .AsNoTracking()
            .IgnoreQueryFilters([WTFDbContext.BranchFilterName])
            .Where(o => orderIds.Contains(o.Id) && (!filterByBranch || allowedBranchIds.Contains(o.BranchId)))
            .ToDictionaryAsync(o => o.Id, o => o.BranchId, cancellationToken);
    }

    private static string SeverityName(byte severity) => severity switch
    {
        NotificationSeverity.Critical => "Critical",
        NotificationSeverity.Warning => "Warning",
        _ => "Info"
    };
}

public class GetNotificationCountsHandler(WTFDbContext db, IHttpContextAccessor httpContextAccessor)
    : IRequestHandler<GetNotificationCountsQuery, NotificationCountsDto>
{
    public Task<NotificationCountsDto> Handle(GetNotificationCountsQuery request, CancellationToken cancellationToken) =>
        NotificationCounts.ForAsync(db, httpContextAccessor.HttpContext!.User.GetUserId(), cancellationToken);
}

public class MarkNotificationsReadHandler(
    WTFDbContext db,
    IHttpContextAccessor httpContextAccessor,
    INotificationService notifications) : IRequestHandler<MarkNotificationsReadCommand, NotificationCountsDto>
{
    public async Task<NotificationCountsDto> Handle(MarkNotificationsReadCommand request, CancellationToken cancellationToken)
    {
        var userId = httpContextAccessor.HttpContext!.User.GetUserId();
        var unread = db.Notifications.Where(n => n.UserId == userId && n.ReadAt == null);
        if (request.Ids is { Count: > 0 })
        {
            var ids = request.Ids;
            unread = unread.Where(n => ids.Contains(n.Id));
        }

        if (!string.IsNullOrWhiteSpace(request.Kind))
        {
            unread = unread.Where(n => n.Kind == request.Kind);
        }

        if (!string.IsNullOrWhiteSpace(request.Path))
        {
            var path = request.Path.Split('?')[0];
            unread = unread.Where(n => n.Path == path);
        }

        var now = DateTime.UtcNow;
        var changed = false;
        foreach (var notification in await unread.ToListAsync(cancellationToken))
        {
            notification.ReadAt = now;
            changed = true;
        }

        if (changed)
        {
            await db.SaveChangesAsync(cancellationToken);

            // Other devices of the same person drop their count too.
            await notifications.CountsChangedAsync([userId], cancellationToken);
        }

        return await NotificationCounts.ForAsync(db, userId, cancellationToken);
    }
}
