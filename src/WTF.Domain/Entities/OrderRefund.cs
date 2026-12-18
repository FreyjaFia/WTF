using System;
using System.Collections.Generic;

namespace WTF.Domain.Entities;

public partial class OrderRefund
{
    public Guid Id { get; set; }

    public Guid OrderId { get; set; }

    public byte Kind { get; set; }

    public int? ReasonId { get; set; }

    public string ReasonName { get; set; } = null!;

    public string? Note { get; set; }

    public decimal? Amount { get; set; }

    public decimal? TipsAmount { get; set; }

    public int? PaymentMethodId { get; set; }

    public int LinesNotReturned { get; set; }

    public Guid RequestedBy { get; set; }

    public DateTime RequestedAt { get; set; }

    public Guid? ApprovedBy { get; set; }

    public DateTime? ApprovedAt { get; set; }

    public byte ApprovalMode { get; set; }

    public Guid? VoidRequestId { get; set; }

    public DateTime CreatedAt { get; set; }

    public Guid TenantId { get; set; }

    public Guid BranchId { get; set; }

    public virtual User? ApprovedByNavigation { get; set; }

    public virtual Branch Branch { get; set; } = null!;

    public virtual Order Order { get; set; } = null!;

    public virtual PaymentMethod? PaymentMethod { get; set; }

    public virtual RefundReason? Reason { get; set; }

    public virtual User RequestedByNavigation { get; set; } = null!;

    public virtual Tenant Tenant { get; set; } = null!;

    public virtual VoidRequest? VoidRequest { get; set; }
}
