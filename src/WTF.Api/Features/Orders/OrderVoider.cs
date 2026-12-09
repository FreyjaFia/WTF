using Microsoft.AspNetCore.SignalR;
using Microsoft.EntityFrameworkCore;
using WTF.Api.Common.Orders;
using WTF.Api.Features.Audit.Enums;
using WTF.Api.Features.Conversations;
using WTF.Api.Features.Inventory;
using WTF.Api.Features.Orders.DTOs;
using WTF.Api.Features.Orders.Enums;
using WTF.Api.Hubs;
using WTF.Api.Services;
using WTF.Calculations.Kitchen;
using WTF.Calculations.Orders;
using WTF.Domain.Data;
using WTF.Domain.Entities;

namespace WTF.Api.Features.Orders;

public record OrderVoidRequest(
    int? ReasonId,
    string? Note,
    IReadOnlyList<Guid>? NotReturnedLineIds,
    Guid? ApprovedBy = null,
    DateTime? ApprovedAt = null,
    byte ApprovalMode = 0,
    Guid? VoidRequestId = null,
    Guid? RequestedBy = null,
    DateTime? RequestedAt = null);

public interface IOrderVoider
{
    Task<OrderDto?> VoidAsync(Guid orderId, Guid userId, OrderVoidRequest request, CancellationToken cancellationToken);
}

public class OrderVoider(
    WTFDbContext db,
    IHttpContextAccessor httpContextAccessor,
    IHubContext<DashboardHub> dashboardHub,
    IAuditService auditService,
    IPushNotificationService pushNotifications,
    IConversationNotifier conversationNotifier,
    IOrderStockService stockService) : IOrderVoider
{
    public async Task<OrderDto?> VoidAsync(Guid orderId, Guid userId, OrderVoidRequest request, CancellationToken cancellationToken)
    {
        var order = await db.Orders
            .Include(o => o.OrderItems)
                .ThenInclude(oi => oi.Product)
            .Include(o => o.OrderBundlePromotions)
            .Include(o => o.OrderSeniorPwdDiscounts)
            .FirstOrDefaultAsync(o => o.Id == orderId, cancellationToken);

        if (order is null)
        {
            return null;
        }

        var currentStatus = (OrderStatusEnum)order.StatusId;

        if (currentStatus == OrderStatusEnum.PendingApproval)
        {
            throw new InvalidOperationException("This order is waiting for approval. Accept or reject it instead.");
        }

        if (currentStatus == OrderStatusEnum.PendingReview)
        {
            throw new InvalidOperationException("This order is waiting for an Admin to review it. Approve or reject it instead.");
        }

        if (currentStatus == OrderStatusEnum.Cancelled || currentStatus == OrderStatusEnum.Refunded)
        {
            throw new InvalidOperationException("Order has already been voided.");
        }

        var kind = RefundRules.KindFor(order.StatusId)
            ?? throw new InvalidOperationException("Order has already been voided.");
        var newStatus = kind == RefundRules.KindRefunded ? OrderStatusEnum.Refunded : OrderStatusEnum.Cancelled;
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

        var notReturnedLineIds = (request.NotReturnedLineIds ?? []).ToHashSet();
        var lineIds = order.OrderItems.Where(oi => oi.ParentOrderItemId == null).Select(oi => oi.Id).ToHashSet();
        if (!notReturnedLineIds.IsSubsetOf(lineIds))
        {
            throw new InvalidOperationException("A line that was not returned to stock is not on this order.");
        }

        await using var ownTransaction = db.Database.CurrentTransaction is null
            ? await db.Database.BeginTransactionAsync(cancellationToken)
            : null;

        if (db.Database.IsRelational())
        {
            // Claim the status first: a second voider waits on the row lock, then finds the order already changed.
            var claimedStatusId = order.StatusId;
            var claimed = await db.Orders
                .Where(o => o.Id == order.Id && o.StatusId == claimedStatusId)
                .ExecuteUpdateAsync(setters => setters.SetProperty(o => o.StatusId, (int)newStatus), cancellationToken);
            if (claimed != 1)
            {
                throw new InvalidOperationException("Order has already been voided.");
            }
        }

        // Capture price snapshot (resolve add-on overrides)
        var parentProductByOrderItemId = order.OrderItems
            .Where(oi => oi.ParentOrderItemId == null)
            .ToDictionary(oi => oi.Id, oi => oi.ProductId);

        await BranchPriceLookup.StampAsync(db, [order], cancellationToken);

        foreach (var orderItem in order.OrderItems)
        {
            if (orderItem.Price != null)
            {
                continue;
            }

            if (orderItem.ParentOrderItemId == null)
            {
                orderItem.Price = OrderMetrics.ListPrice(orderItem);
                continue;
            }

            if (!parentProductByOrderItemId.TryGetValue(orderItem.ParentOrderItemId.Value, out var parentProductId))
            {
                orderItem.Price = OrderMetrics.ListPrice(orderItem);
                continue;
            }

            var overridePrice = await db.ProductAddOnPriceOverrides
                .Where(o => o.ProductId == parentProductId && o.AddOnId == orderItem.ProductId && o.IsActive)
                .Select(o => (decimal?)o.Price)
                .FirstOrDefaultAsync(cancellationToken);

            orderItem.Price = overridePrice ?? OrderMetrics.ListPrice(orderItem);
        }

        // Pending -> Cancelled, Completed -> Refunded
        order.StatusId = (int)newStatus;
        order.Note = note ?? reason?.Name;
        order.UpdatedAt = DateTime.UtcNow;
        order.UpdatedBy = userId;

        var overridePrices = await AddOnPriceLookup.ForOrdersAsync(db, [order], cancellationToken);
        var totalAmount = OrderMetrics.ComputeOrderTotal(order, overridePrices);

        db.OrderRefunds.Add(new OrderRefund
        {
            OrderId = order.Id,
            BranchId = order.BranchId,
            Kind = kind,
            ReasonId = reason?.Id,
            ReasonName = reason?.Name ?? "Not recorded",
            Note = note,
            Amount = RefundRules.AmountToGiveBack(totalAmount),
            TipsAmount = RefundRules.TipsToGiveBack(order.Tips),
            PaymentMethodId = order.PaymentMethodId,
            LinesNotReturned = notReturnedLineIds.Count,
            RequestedBy = request.RequestedBy ?? userId,
            RequestedAt = request.RequestedAt ?? order.UpdatedAt.Value,
            ApprovedBy = request.ApprovedBy,
            ApprovedAt = request.ApprovedAt,
            ApprovalMode = request.ApprovalMode,
            VoidRequestId = request.VoidRequestId,
            CreatedAt = order.UpdatedAt.Value
        });

        if (request.VoidRequestId is { } voidRequestId)
        {
            var voidRequest = await db.VoidRequests
                .IgnoreQueryFilters([WTFDbContext.BranchFilterName])
                .FirstOrDefaultAsync(r => r.Id == voidRequestId && r.Status == VoidApprovalRules.StatusOpen, cancellationToken)
                ?? throw new InvalidOperationException(VoidApprovalRules.RequestClosedMessage);
            voidRequest.Status = VoidApprovalRules.StatusApproved;
            voidRequest.DecidedBy = request.ApprovedBy;
            voidRequest.DecidedAt = request.ApprovedAt;
        }

        var chat = await ConversationStore.AddSystemMessageAsync(
            db, order, OrderChatLines.For(newStatus)!, userId, order.UpdatedAt.Value, cancellationToken);

        await db.SaveChangesAsync(cancellationToken);

        // A pending order never took stock, so only a refunded sale gives some back (or writes it off as waste).
        if (currentStatus == OrderStatusEnum.Completed)
        {
            await stockService.RestoreForOrderAsync(order.Id, userId, notReturnedLineIds, cancellationToken);
        }

        if (ownTransaction is not null)
        {
            await ownTransaction.CommitAsync(cancellationToken);
        }

        await conversationNotifier.OrderChangedAsync(order, chat, cancellationToken);

        var items = await db.OrderItems
            .Where(oi => oi.OrderId == order.Id && oi.ParentOrderItemId == null)
            .Include(oi => oi.Product)
            .Include(oi => oi.InverseParentOrderItem)
                .ThenInclude(child => child.Product)
            .OrderBy(oi => oi.SortOrder)
            .ThenBy(oi => oi.Id)
            .Select(oi => new OrderItemDto(
                oi.Id,
                oi.ProductId,
                oi.Product.Name,
                oi.Quantity,
                oi.Price,
                oi.InverseParentOrderItem
                    .OrderBy(child => child.SortOrder)
                    .ThenBy(child => child.Id)
                    .Select(child => new OrderItemDto(
                        child.Id,
                        child.ProductId,
                        child.Product.Name,
                        child.Quantity,
                        child.Price,
                        new List<OrderItemDto>(),
                        child.SpecialInstructions,
                        child.BundlePromotionId
                    )).ToList(),
                oi.SpecialInstructions,
                oi.BundlePromotionId,
                oi.OriginalPrice,
                oi.PromoLabel,
                oi.DiscountPromotionId,
                oi.SeniorPwdDiscountId,
                oi.SeniorPwdVatExempt,
                oi.SeniorPwdDiscount
            ))
            .ToListAsync(cancellationToken);

        var bundlePromotions = await db.OrderBundlePromotions
            .Where(obp => obp.OrderId == order.Id)
            .Include(obp => obp.Promotion)
            .Select(obp => new OrderBundlePromotionDto(
                obp.PromotionId,
                obp.Promotion.Name,
                obp.Quantity,
                obp.UnitPrice))
            .ToListAsync(cancellationToken);

        await dashboardHub.Clients.Group(HubNames.Groups.DashboardViewers(db.StampTenantId, order.BranchId))
            .SendAsync(HubNames.Events.DashboardUpdated, cancellationToken);
        await dashboardHub.Clients.Group(HubNames.Groups.DashboardViewers(db.StampTenantId, order.BranchId))
            .SendAsync(HubNames.Events.OrderUpdated, order.Id, cancellationToken);

        await pushNotifications.SendOrderStatusChangedAsync(
            order,
            totalAmount,
            newStatus,
            userId,
            cancellationToken);

        if (KitchenBoardRules.IsStopMakingCard((int)newStatus, order.KitchenStatus, order.KitchenDismissedAt is not null))
        {
            await pushNotifications.SendKitchenStopAsync(order, userId, cancellationToken);
        }

        await auditService.LogAsync(
            action: AuditAction.OrderVoided,
            entityType: AuditEntityType.Order,
            entityId: order.Id.ToString(),
            oldValues: new
            {
                Status = currentStatus
            },
            newValues: new
            {
                Status = newStatus,
                Note = order.Note,
                totalAmount,
                Reason = reason?.Name,
                RefundedAmount = RefundRules.AmountToGiveBack(totalAmount),
                RequestedBy = request.RequestedBy ?? userId,
                request.ApprovedBy,
                request.ApprovalMode
            },
            userId: userId,
            cancellationToken: cancellationToken);

        return OrderMapping.ToDto(
            order,
            items,
            totalAmount,
            bundlePromotions,
            order.OrderSeniorPwdDiscounts,
            maskIds: !SeniorPwdMapping.CanSeeFullId(httpContextAccessor),
            refund: await OrderRefundMapping.LoadAsync(db, order.Id, cancellationToken));
    }
}
