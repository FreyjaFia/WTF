using System;
using System.Collections.Generic;

namespace WTF.Domain.Entities;

public partial class Order
{
    public Guid Id { get; set; }

    public int OrderNumber { get; set; }

    public Guid? CustomerId { get; set; }

    public DateTime CreatedAt { get; set; }

    public Guid CreatedBy { get; set; }

    public DateTime? UpdatedAt { get; set; }

    public Guid? UpdatedBy { get; set; }

    public decimal? AmountReceived { get; set; }

    public decimal? ChangeAmount { get; set; }

    public decimal? Tips { get; set; }

    public int StatusId { get; set; }

    public int? PaymentMethodId { get; set; }

    public string? SpecialInstructions { get; set; }

    public string? Note { get; set; }

    public string? OverrideReason { get; set; }

    public DateTime? OverriddenAt { get; set; }

    public byte Source { get; set; }

    public Guid? OrderLinkId { get; set; }

    public byte? FulfillmentType { get; set; }

    public string? DeliveryAddress { get; set; }

    public string? ContactNumber { get; set; }

    public string? RejectionReason { get; set; }

    public DateTime? AcceptedAt { get; set; }

    public DateTime? ReadyAt { get; set; }

    public string? ReviewReasons { get; set; }

    public decimal? QuotedTotal { get; set; }

    public string? OfflineLocalId { get; set; }

    public Guid TenantId { get; set; }

    public string? CustomerAddress { get; set; }

    public DateTime? CatalogSyncedAt { get; set; }

    public byte? KitchenStatus { get; set; }

    public DateTime? KitchenStartedAt { get; set; }

    public DateTime? KitchenServedAt { get; set; }

    public Guid? KitchenUpdatedBy { get; set; }

    public DateTime? KitchenChangedAt { get; set; }

    public string? KitchenChangeNote { get; set; }

    public byte? KitchenChangeKind { get; set; }

    public DateTime? KitchenDismissedAt { get; set; }

    public Guid BranchId { get; set; }

    public virtual Branch Branch { get; set; } = null!;

    public virtual Conversation? Conversation { get; set; }

    public virtual User CreatedByNavigation { get; set; } = null!;

    public virtual Customer? Customer { get; set; }

    public virtual ICollection<OrderBundlePromotion> OrderBundlePromotions { get; set; } = new List<OrderBundlePromotion>();

    public virtual ICollection<OrderItem> OrderItems { get; set; } = new List<OrderItem>();

    public virtual ShortLink? OrderLink { get; set; }

    public virtual OrderRefund? OrderRefund { get; set; }

    public virtual ICollection<OrderReviewReason> OrderReviewReasons { get; set; } = new List<OrderReviewReason>();

    public virtual ICollection<OrderSeniorPwdDiscount> OrderSeniorPwdDiscounts { get; set; } = new List<OrderSeniorPwdDiscount>();

    public virtual PaymentMethod? PaymentMethod { get; set; }

    public virtual Status Status { get; set; } = null!;

    public virtual Tenant Tenant { get; set; } = null!;

    public virtual ICollection<UnsyncedOrder> UnsyncedOrders { get; set; } = new List<UnsyncedOrder>();

    public virtual User? UpdatedByNavigation { get; set; }

    public virtual VoidRequest? VoidRequest { get; set; }
}
