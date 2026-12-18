using System;
using System.Collections.Generic;

namespace WTF.Domain.Entities;

public partial class LoginAttempt
{
    public long Id { get; set; }

    public string UsernameKey { get; set; } = null!;

    public string? IpAddress { get; set; }

    public DateTime AttemptedAt { get; set; }

    public bool Succeeded { get; set; }

    public Guid? UserId { get; set; }

    public DateTime? ClearedAt { get; set; }
}
