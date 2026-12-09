using MediatR;
using Microsoft.AspNetCore.SignalR;
using Microsoft.EntityFrameworkCore;
using WTF.Api.Common.Auth.Permissions;
using WTF.Api.Common.Extensions;
using WTF.Api.Common.Orders;
using WTF.Api.Common.Tenancy;
using WTF.Api.Features.Audit.Enums;
using WTF.Api.Features.Orders.DTOs;
using WTF.Api.Features.Orders.Enums;
using WTF.Api.Hubs;
using WTF.Api.Services;
using WTF.Calculations.Orders;
using WTF.Domain.Data;
using WTF.Domain.Entities;

namespace WTF.Api.Features.Orders;

public record CreateVoidRequestCommand(
    Guid OrderId,
    int? ReasonId,
    string? Note,
    IReadOnlyList<Guid>? NotReturnedLineIds = null) : IRequest<VoidRequestDto?>;

public class CreateVoidRequestHandler(
    WTFDbContext db,
    IHttpContextAccessor httpContextAccessor,
    IAuditService auditService,
    IPushNotificationService pushNotifications,
    IHubContext<DashboardHub> dashboardHub,
    TimeProvider clock) : IRequestHandler<CreateVoidRequestCommand, VoidRequestDto?>
{
    public async Task<VoidRequestDto?> Handle(CreateVoidRequestCommand request, CancellationToken cancellationToken)
    {
        var user = httpContextAccessor.HttpContext!.User;
        var userId = user.GetUserId();
        var now = clock.GetUtcNow().UtcDateTime;

        var order = await db.Orders
            .AsNoTracking()
            .Include(o => o.Branch)
            .Include(o => o.OrderItems)
                .ThenInclude(oi => oi.Product)
            .Include(o => o.OrderBundlePromotions)
            .Include(o => o.OrderSeniorPwdDiscounts)
            .FirstOrDefaultAsync(o => o.Id == request.OrderId, cancellationToken);
        if (order is null)
        {
            return null;
        }

        var kind = KindOrThrow(order);

        var settings = await TenantSettingsLookup.LoadVoidApprovalAsync(db, cancellationToken);
        var canVoidDirectly = PermissionChecks.Has(user, PermissionKeys.OrdersVoidDirect);
        if (!VoidApprovalRules.NeedsApproval(settings.Mode, kind, canVoidDirectly))
        {
            throw new InvalidOperationException("This order does not need a manager's approval. Use the normal button.");
        }

        await VoidRequestMapping.ExpireOverdueAsync(db, now, cancellationToken);
        var existing = await VoidRequestMapping.InAllowedBranches(db)
            .AsNoTracking()
            .FirstOrDefaultAsync(r => r.OrderId == order.Id && r.Status == VoidApprovalRules.StatusOpen, cancellationToken);
        if (existing is not null)
        {
            return (await VoidRequestMapping.ToDtosAsync(db, [existing], true, cancellationToken))[0];
        }

        var note = string.IsNullOrWhiteSpace(request.Note) ? null : request.Note.Trim();
        OrderInputValidation.EnsureNoteLength(note);

        var reason = request.ReasonId is { } reasonId
            ? await db.RefundReasons.AsNoTracking().FirstOrDefaultAsync(r => r.Id == reasonId, cancellationToken)
                ?? throw new InvalidOperationException(RefundRules.ReasonUnavailableMessage)
            : null;
        var problem = RefundRules.Check(
            kind,
            reason is null ? null : new RefundRules.ReasonFacts(reason.Name, reason.IsActive, reason.RequiresNote, reason.AppliesTo),
            note);
        if (problem is not null)
        {
            throw new InvalidOperationException(problem);
        }

        var notReturned = (request.NotReturnedLineIds ?? []).ToHashSet();
        var lineIds = order.OrderItems.Where(oi => oi.ParentOrderItemId == null).Select(oi => oi.Id).ToHashSet();
        if (!notReturned.IsSubsetOf(lineIds))
        {
            throw new InvalidOperationException("A line that was not returned to stock is not on this order.");
        }

        var overridePrices = await AddOnPriceLookup.ForOrdersAsync(db, [order], cancellationToken);
        var total = OrderMetrics.ComputeOrderTotal(order, overridePrices);

        var entity = new VoidRequest
        {
            OrderId = order.Id,
            BranchId = order.BranchId,
            Kind = kind,
            ReasonId = reason?.Id,
            ReasonName = reason?.Name ?? "Not recorded",
            Note = note,
            NotReturnedLineIds = VoidRequestMapping.SerializeLineIds(notReturned),
            OrderTotal = total,
            OrderUpdatedAt = order.UpdatedAt,
            Status = VoidApprovalRules.StatusOpen,
            RequestedBy = userId,
            RequestedAt = now,
            ExpiresAt = VoidApprovalRules.ExpiresAt(now, settings.ExpiryMinutes)
        };
        db.VoidRequests.Add(entity);

        try
        {
            await db.SaveChangesAsync(cancellationToken);
        }
        catch (DbUpdateException)
        {
            // Two people asked at the same moment: the second one gets the request that was saved first.
            db.ChangeTracker.Clear();
            var saved = await VoidRequestMapping.InAllowedBranches(db)
                .AsNoTracking()
                .FirstOrDefaultAsync(r => r.OrderId == order.Id && r.Status == VoidApprovalRules.StatusOpen, cancellationToken);
            if (saved is null)
            {
                throw;
            }

            return (await VoidRequestMapping.ToDtosAsync(db, [saved], true, cancellationToken))[0];
        }

        await auditService.LogAsync(
            AuditAction.OrderVoidRequested,
            AuditEntityType.VoidRequest,
            entity.Id.ToString(),
            newValues: new { order.OrderNumber, Kind = kind, Reason = entity.ReasonName, entity.Note, Amount = total },
            userId: userId,
            cancellationToken: cancellationToken);

        var requester = await db.Users
            .AsNoTracking()
            .Where(u => u.Id == userId)
            .Select(u => u.FirstName)
            .FirstOrDefaultAsync(cancellationToken);
        await pushNotifications.SendVoidRequestedAsync(order, entity, requester ?? "Someone", total, userId, cancellationToken);
        await VoidRequestSignals.OrderChangedAsync(dashboardHub, db, order, cancellationToken);

        return (await VoidRequestMapping.ToDtosAsync(db, [entity], true, cancellationToken))[0];
    }

    private static byte KindOrThrow(Order order)
    {
        var status = (OrderStatusEnum)order.StatusId;
        if (status == OrderStatusEnum.PendingApproval)
        {
            throw new InvalidOperationException("This order is waiting for approval. Accept or reject it instead.");
        }

        if (status == OrderStatusEnum.PendingReview)
        {
            throw new InvalidOperationException("This order is waiting for an Admin to review it. Approve or reject it instead.");
        }

        return RefundRules.KindFor(order.StatusId)
            ?? throw new InvalidOperationException("Order has already been voided.");
    }
}

internal static class VoidRequestSignals
{
    public static async Task OrderChangedAsync(
        IHubContext<DashboardHub> dashboardHub, WTFDbContext db, Order order, CancellationToken cancellationToken)
    {
        try
        {
            var group = HubNames.Groups.DashboardViewers(db.StampTenantId, order.BranchId);
            await dashboardHub.Clients.Group(group).SendAsync(HubNames.Events.DashboardUpdated, cancellationToken);
            await dashboardHub.Clients.Group(group).SendAsync(HubNames.Events.OrderUpdated, order.Id, cancellationToken);
        }
        catch (Exception)
        {
            // Live updates are a convenience; the next refresh shows the same.
        }
    }
}
