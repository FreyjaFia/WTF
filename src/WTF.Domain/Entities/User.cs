using System;
using System.Collections.Generic;

namespace WTF.Domain.Entities;

public partial class User
{
    public Guid Id { get; set; }

    public string Username { get; set; } = null!;

    public string PasswordHash { get; set; } = null!;

    public string FirstName { get; set; } = null!;

    public string LastName { get; set; } = null!;

    public bool IsActive { get; set; }

    public int RoleId { get; set; }

    public DateTime CreatedAt { get; set; }

    public Guid CreatedBy { get; set; }

    public DateTime? UpdatedAt { get; set; }

    public Guid? UpdatedBy { get; set; }

    public Guid TenantId { get; set; }

    public bool MustChangePassword { get; set; }

    public Guid? DefaultBranchId { get; set; }

    public byte BranchScope { get; set; }

    public virtual ICollection<AuditLog> AuditLogs { get; set; } = new List<AuditLog>();

    public virtual ICollection<ConversationMessage> ConversationMessages { get; set; } = new List<ConversationMessage>();

    public virtual User CreatedByNavigation { get; set; } = null!;

    public virtual ICollection<Customer> CustomerCreatedByNavigations { get; set; } = new List<Customer>();

    public virtual ICollection<Customer> CustomerUpdatedByNavigations { get; set; } = new List<Customer>();

    public virtual Branch? DefaultBranch { get; set; }

    public virtual ICollection<Expense> ExpenseCreatedByNavigations { get; set; } = new List<Expense>();

    public virtual ICollection<Expense> ExpenseUpdatedByNavigations { get; set; } = new List<Expense>();

    public virtual ICollection<User> InverseCreatedByNavigation { get; set; } = new List<User>();

    public virtual ICollection<User> InverseUpdatedByNavigation { get; set; } = new List<User>();

    public virtual ICollection<ItemAlertRecipient> ItemAlertRecipientCreatedByNavigations { get; set; } = new List<ItemAlertRecipient>();

    public virtual ICollection<ItemAlertRecipient> ItemAlertRecipientUsers { get; set; } = new List<ItemAlertRecipient>();

    public virtual ICollection<Item> ItemCreatedByNavigations { get; set; } = new List<Item>();

    public virtual ICollection<ItemPriceHistory> ItemPriceHistories { get; set; } = new List<ItemPriceHistory>();

    public virtual ICollection<ItemSupplier> ItemSupplierCreatedByNavigations { get; set; } = new List<ItemSupplier>();

    public virtual ICollection<ItemSupplierPriceHistory> ItemSupplierPriceHistories { get; set; } = new List<ItemSupplierPriceHistory>();

    public virtual ICollection<ItemSupplier> ItemSupplierUpdatedByNavigations { get; set; } = new List<ItemSupplier>();

    public virtual ICollection<Item> ItemUpdatedByNavigations { get; set; } = new List<Item>();

    public virtual ICollection<Notification> Notifications { get; set; } = new List<Notification>();

    public virtual ICollection<OfflineSyncPolicy> OfflineSyncPolicies { get; set; } = new List<OfflineSyncPolicy>();

    public virtual ICollection<Order> OrderCreatedByNavigations { get; set; } = new List<Order>();

    public virtual ICollection<OrderRefund> OrderRefundApprovedByNavigations { get; set; } = new List<OrderRefund>();

    public virtual ICollection<OrderRefund> OrderRefundRequestedByNavigations { get; set; } = new List<OrderRefund>();

    public virtual ICollection<OrderSeniorPwdDiscount> OrderSeniorPwdDiscounts { get; set; } = new List<OrderSeniorPwdDiscount>();

    public virtual ICollection<Order> OrderUpdatedByNavigations { get; set; } = new List<Order>();

    public virtual ICollection<Product> ProductCreatedByNavigations { get; set; } = new List<Product>();

    public virtual ICollection<ProductItemLink> ProductItemLinkCreatedByNavigations { get; set; } = new List<ProductItemLink>();

    public virtual ICollection<ProductItemLink> ProductItemLinkUpdatedByNavigations { get; set; } = new List<ProductItemLink>();

    public virtual ICollection<ProductPriceHistory> ProductPriceHistories { get; set; } = new List<ProductPriceHistory>();

    public virtual ICollection<ProductSizeAmount> ProductSizeAmountCreatedByNavigations { get; set; } = new List<ProductSizeAmount>();

    public virtual ICollection<ProductSizeAmount> ProductSizeAmountUpdatedByNavigations { get; set; } = new List<ProductSizeAmount>();

    public virtual ICollection<Product> ProductUpdatedByNavigations { get; set; } = new List<Product>();

    public virtual ICollection<Promotion> PromotionCreatedByNavigations { get; set; } = new List<Promotion>();

    public virtual ICollection<Promotion> PromotionUpdatedByNavigations { get; set; } = new List<Promotion>();

    public virtual ICollection<PurchaseOrder> PurchaseOrderClosedByNavigations { get; set; } = new List<PurchaseOrder>();

    public virtual ICollection<PurchaseOrder> PurchaseOrderCreatedByNavigations { get; set; } = new List<PurchaseOrder>();

    public virtual ICollection<PurchaseOrder> PurchaseOrderSentByNavigations { get; set; } = new List<PurchaseOrder>();

    public virtual ICollection<PushNotificationToken> PushNotificationTokens { get; set; } = new List<PushNotificationToken>();

    public virtual ICollection<RefreshToken> RefreshTokens { get; set; } = new List<RefreshToken>();

    public virtual ICollection<RefundReason> RefundReasonCreatedByNavigations { get; set; } = new List<RefundReason>();

    public virtual ICollection<RefundReason> RefundReasonUpdatedByNavigations { get; set; } = new List<RefundReason>();

    public virtual UserRole Role { get; set; } = null!;

    public virtual ICollection<ShortLink> ShortLinks { get; set; } = new List<ShortLink>();

    public virtual ICollection<StockCount> StockCountCancelledByNavigations { get; set; } = new List<StockCount>();

    public virtual ICollection<StockCount> StockCountCreatedByNavigations { get; set; } = new List<StockCount>();

    public virtual ICollection<StockCountLine> StockCountLines { get; set; } = new List<StockCountLine>();

    public virtual ICollection<StockCount> StockCountPostedByNavigations { get; set; } = new List<StockCount>();

    public virtual ICollection<StockMovement> StockMovements { get; set; } = new List<StockMovement>();

    public virtual ICollection<StockReceipt> StockReceipts { get; set; } = new List<StockReceipt>();

    public virtual ICollection<StockTransfer> StockTransfers { get; set; } = new List<StockTransfer>();

    public virtual ICollection<StockWaste> StockWasteCreatedByNavigations { get; set; } = new List<StockWaste>();

    public virtual ICollection<StockWaste> StockWasteReversedByNavigations { get; set; } = new List<StockWaste>();

    public virtual ICollection<StockWaste> StockWasteReviewedByNavigations { get; set; } = new List<StockWaste>();

    public virtual ICollection<Supplier> SupplierCreatedByNavigations { get; set; } = new List<Supplier>();

    public virtual ICollection<Supplier> SupplierUpdatedByNavigations { get; set; } = new List<Supplier>();

    public virtual Tenant Tenant { get; set; } = null!;

    public virtual ICollection<UnsyncedOrder> UnsyncedOrderCashierUsers { get; set; } = new List<UnsyncedOrder>();

    public virtual ICollection<UnsyncedOrder> UnsyncedOrderResolvedByNavigations { get; set; } = new List<UnsyncedOrder>();

    public virtual User? UpdatedByNavigation { get; set; }

    public virtual ICollection<UserBranch> UserBranches { get; set; } = new List<UserBranch>();

    public virtual UserImage? UserImage { get; set; }

    public virtual ICollection<UserNotificationMute> UserNotificationMutes { get; set; } = new List<UserNotificationMute>();

    public virtual ICollection<VoidRequest> VoidRequestDecidedByNavigations { get; set; } = new List<VoidRequest>();

    public virtual ICollection<VoidRequest> VoidRequestRequestedByNavigations { get; set; } = new List<VoidRequest>();

    public virtual ICollection<WasteReason> WasteReasonCreatedByNavigations { get; set; } = new List<WasteReason>();

    public virtual ICollection<WasteReason> WasteReasonUpdatedByNavigations { get; set; } = new List<WasteReason>();
}
