using MediatR;
using Microsoft.AspNetCore.SignalR;
using Microsoft.EntityFrameworkCore;
using WTF.Api.Common.Auth.Permissions;
using WTF.Api.Common.Extensions;
using WTF.Api.Common.Orders;
using WTF.Api.Features.Audit.Enums;
using WTF.Api.Features.Orders.DTOs;
using WTF.Api.Hubs;
using WTF.Api.Services;
using WTF.Calculations.Orders;
using WTF.Domain.Data;
using WTF.Domain.Entities;

namespace WTF.Api.Features.Orders;

public sealed record ApproveVoidRequestCommand(Guid Id) : IRequest<VoidRequestDto?>;

public sealed record RejectVoidRequestCommand(Guid Id, string? DecisionNote) : IRequest<VoidRequestDto?>;

public sealed record CancelVoidRequestCommand(Guid Id) : IRequest<VoidRequestDto?>;

internal static class VoidRequestDecisions
{
    public static async Task<VoidRequest?> FindOpenAsync(WTFDbContext db, Guid id, DateTime now, CancellationToken cancellationToken)
    {
        var request = await VoidRequestMapping.InAllowedBranches(db).FirstOrDefaultAsync(r => r.Id == id, cancellationToken);
        if (request is null)
        {
            return null;
        }

        if (request.Status == VoidApprovalRules.StatusOpen && VoidApprovalRules.IsExpired(request.ExpiresAt, now))
        {
            request.Status = VoidApprovalRules.StatusExpired;
            request.DecidedAt = now;
            await db.SaveChangesAsync(cancellationToken);
        }

        return request;
    }

    public static void EnsureOpen(VoidRequest request)
    {
        if (request.Status == VoidApprovalRules.StatusExpired)
        {
            throw new InvalidOperationException(VoidApprovalRules.RequestExpiredMessage);
        }

        if (request.Status != VoidApprovalRules.StatusOpen)
        {
            throw new InvalidOperationException(VoidApprovalRules.RequestClosedMessage);
        }
    }

    public static async Task<Order?> LoadOrderAsync(WTFDbContext db, Guid orderId, CancellationToken cancellationToken) =>
        await db.Orders
            .AsNoTracking()
            .Include(o => o.Branch)
            .Include(o => o.OrderItems)
                .ThenInclude(oi => oi.Product)
            .Include(o => o.OrderBundlePromotions)
            .Include(o => o.OrderSeniorPwdDiscounts)
            .FirstOrDefaultAsync(o => o.Id == orderId, cancellationToken);

    public static async Task<VoidRequestDto> ToDtoAsync(WTFDbContext db, VoidRequest request, CancellationToken cancellationToken) =>
        (await VoidRequestMapping.ToDtosAsync(db, [request], true, cancellationToken))[0];
}

public sealed class ApproveVoidRequestHandler(
    WTFDbContext db,
    IHttpContextAccessor httpContextAccessor,
    IOrderVoider voider,
    IAuditService auditService,
    IPushNotificationService pushNotifications,
    TimeProvider clock) : IRequestHandler<ApproveVoidRequestCommand, VoidRequestDto?>
{
    public async Task<VoidRequestDto?> Handle(ApproveVoidRequestCommand command, CancellationToken cancellationToken)
    {
        var approverId = httpContextAccessor.HttpContext!.User.GetUserId();
        var now = clock.GetUtcNow().UtcDateTime;

        var request = await VoidRequestDecisions.FindOpenAsync(db, command.Id, now, cancellationToken);
        if (request is null)
        {
            return null;
        }

        VoidRequestDecisions.EnsureOpen(request);
        if (!VoidApprovalRules.CanApprove(request.RequestedBy, approverId))
        {
            throw new InvalidOperationException("You cannot approve your own request. Ask another manager.");
        }

        // The void runs in the branch the person is working in; a request from another branch is opened there first.
        var order = await VoidRequestDecisions.LoadOrderAsync(db, request.OrderId, cancellationToken)
            ?? throw new InvalidOperationException("Open this request in its own branch to decide it.");

        var overridePrices = await AddOnPriceLookup.ForOrdersAsync(db, [order], cancellationToken);
        var total = OrderMetrics.ComputeOrderTotal(order, overridePrices);
        if (RefundRules.KindFor(order.StatusId) != request.Kind
            || VoidApprovalRules.OrderChanged(request.OrderTotal, request.OrderUpdatedAt, total, order.UpdatedAt))
        {
            request.Status = VoidApprovalRules.StatusStale;
            request.DecidedAt = now;
            await db.SaveChangesAsync(cancellationToken);
            await pushNotifications.SendVoidDecidedAsync(order, request, cancellationToken);
            throw new InvalidOperationException(VoidApprovalRules.OrderChangedMessage);
        }

        await voider.VoidAsync(
            order.Id,
            approverId,
            new OrderVoidRequest(
                request.ReasonId,
                request.Note,
                VoidRequestMapping.LineIds(request),
                approverId,
                now,
                VoidApprovalRules.ApprovalRemote,
                request.Id,
                request.RequestedBy,
                request.RequestedAt),
            cancellationToken);

        await auditService.LogAsync(
            AuditAction.OrderVoidApproved,
            AuditEntityType.VoidRequest,
            request.Id.ToString(),
            newValues: new { order.OrderNumber, request.Kind, Reason = request.ReasonName, request.RequestedBy, ApprovalMode = VoidApprovalRules.ApprovalRemote },
            userId: approverId,
            cancellationToken: cancellationToken);

        db.ChangeTracker.Clear();
        var saved = await VoidRequestMapping.InAllowedBranches(db).AsNoTracking().FirstAsync(r => r.Id == command.Id, cancellationToken);
        return await VoidRequestDecisions.ToDtoAsync(db, saved, cancellationToken);
    }
}

public sealed class RejectVoidRequestHandler(
    WTFDbContext db,
    IHttpContextAccessor httpContextAccessor,
    IAuditService auditService,
    IPushNotificationService pushNotifications,
    IHubContext<DashboardHub> dashboardHub,
    TimeProvider clock) : IRequestHandler<RejectVoidRequestCommand, VoidRequestDto?>
{
    public async Task<VoidRequestDto?> Handle(RejectVoidRequestCommand command, CancellationToken cancellationToken)
    {
        var approverId = httpContextAccessor.HttpContext!.User.GetUserId();
        var now = clock.GetUtcNow().UtcDateTime;

        var note = string.IsNullOrWhiteSpace(command.DecisionNote) ? null : command.DecisionNote.Trim();
        if (note is null)
        {
            throw new InvalidOperationException(VoidApprovalRules.DecisionNoteRequiredMessage);
        }

        if (note.Length > VoidApprovalRules.MaxDecisionNoteLength)
        {
            throw new InvalidOperationException($"Keep the note to {VoidApprovalRules.MaxDecisionNoteLength} characters.");
        }

        var request = await VoidRequestDecisions.FindOpenAsync(db, command.Id, now, cancellationToken);
        if (request is null)
        {
            return null;
        }

        VoidRequestDecisions.EnsureOpen(request);
        if (!VoidApprovalRules.CanApprove(request.RequestedBy, approverId))
        {
            throw new InvalidOperationException("You cannot decide your own request. Cancel it instead.");
        }

        request.Status = VoidApprovalRules.StatusRejected;
        request.DecidedBy = approverId;
        request.DecidedAt = now;
        request.DecisionNote = note;
        await db.SaveChangesAsync(cancellationToken);

        await auditService.LogAsync(
            AuditAction.OrderVoidRejected,
            AuditEntityType.VoidRequest,
            request.Id.ToString(),
            newValues: new { request.Kind, Reason = request.ReasonName, request.RequestedBy, DecisionNote = note },
            userId: approverId,
            cancellationToken: cancellationToken);

        var order = await VoidRequestDecisions.LoadOrderAsync(db, request.OrderId, cancellationToken);
        if (order is not null)
        {
            await pushNotifications.SendVoidDecidedAsync(order, request, cancellationToken);
            await VoidRequestSignals.OrderChangedAsync(dashboardHub, db, order, cancellationToken);
        }

        return await VoidRequestDecisions.ToDtoAsync(db, request, cancellationToken);
    }
}

public sealed class CancelVoidRequestHandler(
    WTFDbContext db,
    IHttpContextAccessor httpContextAccessor,
    IAuditService auditService,
    IHubContext<DashboardHub> dashboardHub,
    TimeProvider clock) : IRequestHandler<CancelVoidRequestCommand, VoidRequestDto?>
{
    public async Task<VoidRequestDto?> Handle(CancelVoidRequestCommand command, CancellationToken cancellationToken)
    {
        var user = httpContextAccessor.HttpContext!.User;
        var userId = user.GetUserId();
        var now = clock.GetUtcNow().UtcDateTime;

        var request = await VoidRequestDecisions.FindOpenAsync(db, command.Id, now, cancellationToken);
        if (request is null)
        {
            return null;
        }

        if (request.RequestedBy != userId && !PermissionChecks.Has(user, PermissionKeys.OrdersVoidApprove))
        {
            return null;
        }

        VoidRequestDecisions.EnsureOpen(request);
        request.Status = VoidApprovalRules.StatusCancelled;
        request.DecidedBy = userId;
        request.DecidedAt = now;
        await db.SaveChangesAsync(cancellationToken);

        await auditService.LogAsync(
            AuditAction.OrderVoidRequestCancelled,
            AuditEntityType.VoidRequest,
            request.Id.ToString(),
            newValues: new { request.Kind, Reason = request.ReasonName, request.RequestedBy },
            userId: userId,
            cancellationToken: cancellationToken);

        var order = await VoidRequestDecisions.LoadOrderAsync(db, request.OrderId, cancellationToken);
        if (order is not null)
        {
            await VoidRequestSignals.OrderChangedAsync(dashboardHub, db, order, cancellationToken);
        }

        return await VoidRequestDecisions.ToDtoAsync(db, request, cancellationToken);
    }
}
