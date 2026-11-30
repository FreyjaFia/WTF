using System;
using System.Collections.Generic;

namespace WTF.Domain.Entities;

public partial class UserNotificationMute
{
    public Guid UserId { get; set; }

    public string GroupKey { get; set; } = null!;

    public Guid TenantId { get; set; }

    public DateTime CreatedAt { get; set; }

    public virtual Tenant Tenant { get; set; } = null!;

    public virtual User User { get; set; } = null!;
}
