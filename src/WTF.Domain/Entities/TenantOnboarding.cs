namespace WTF.Domain.Entities;

public partial class TenantOnboarding
{
    public Guid TenantId { get; set; }

    public DateTime StartedAt { get; set; }

    public DateTime? WizardCompletedAt { get; set; }

    public DateTime? DismissedAt { get; set; }

    public byte StarterMenu { get; set; }

    public string? DismissedSteps { get; set; }

    public DateTime? MenuPublishedAt { get; set; }

    public virtual Tenant Tenant { get; set; } = null!;
}
