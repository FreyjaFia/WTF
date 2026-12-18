using System;
using System.Collections.Generic;

namespace WTF.Domain.Entities;

public partial class VoidRequest
{
    public Guid Id { get; set; }

    public Guid OrderId { get; set; }

    public byte Kind { get; set; }

    public int? ReasonId { get; set; }

    public string ReasonName { get; set; } = null!;

    public string? Note { get; set; }

    public string? NotReturnedLineIds { get; set; }

    public decimal OrderTotal { get; set; }

    public DateTime? OrderUpdatedAt { get; set; }

    public byte Status { get; set; }

    public Guid RequestedBy { get; set; }

    public DateTime RequestedAt { get; set; }

    public Guid? DecidedBy { get; set; }

    public DateTime? DecidedAt { get; set; }

    public string? DecisionNote { get; set; }

    public DateTime ExpiresAt { get; set; }

    public Guid TenantId { get; set; }

    public Guid BranchId { get; set; }

    public virtual Branch Branch { get; set; } = null!;

    public virtual User? DecidedByNavigation { get; set; }

    public virtual Order Order { get; set; } = null!;

    public virtual ICollection<OrderRefund> OrderRefunds { get; set; } = new List<OrderRefund>();

    public virtual RefundReason? Reason { get; set; }

    public virtual User RequestedByNavigation { get; set; } = null!;

    public virtual Tenant Tenant { get; set; } = null!;
}
