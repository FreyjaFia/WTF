using Microsoft.EntityFrameworkCore;
using WTF.Api.Features.Orders.Enums;
using WTF.Calculations.Kitchen;
using WTF.Domain.Data;
using WTF.Domain.Tenancy;

namespace WTF.StagingSeed;

internal sealed record BranchPricing(Dictionary<string, Guid> BranchIds, Dictionary<Guid, Dictionary<Guid, decimal>> Prices);

internal enum SeniorPwdKind : byte
{
    Senior = 1,
    Pwd = 2,
}

internal sealed record OrderLineSpec(string Product, int Quantity, string[] AddOns, decimal? PromoPrice = null, string? PromoLabel = null);

internal sealed record OrderSpec(
    string Label,
    string? Note,
    OrderStatusEnum Status,
    PaymentMethodEnum? Payment,
    string? Customer,
    int HoursAgo,
    OrderLineSpec[] Lines,
    decimal? Tips = null,
    SeniorPwdKind? Senior = null,
    bool FromLink = false,
    HeldSpec? Held = null,
    int MinutesAgo = 0,
    KitchenSpec? Kitchen = null,
    string? Instructions = null,
    string? BranchCode = null,
    string? RefundReason = null,
    string? VoidedBy = null,
    string? ApprovedBy = null);

internal sealed record KitchenSpec(
    KitchenState State,
    int? StartedMinutesAfter = null,
    int? ReadyMinutesAfter = null,
    int? ServedMinutesAfter = null,
    string? ChangeNote = null,
    KitchenChangeKind? ChangeKind = null);

internal sealed record HeldReasonSpec(string Code, ReviewSeverityEnum Severity, string Text, int? LineIndex = null, string? Expected = null, string? Quoted = null);

internal sealed record HeldSpec(string LocalId, decimal QuotedLess, HeldReasonSpec[] Reasons);

internal sealed class SeedContext : WTFDbContext
{
    public SeedContext(DbContextOptions<WTFDbContext> options, Guid tenantId)
        : base(options, new SeedTenant(tenantId))
    {
    }

    protected override void OnConfiguring(DbContextOptionsBuilder optionsBuilder)
    {
        // The provider is already configured through the options.
    }
}

internal sealed class SeedTenant(Guid tenantId) : ICurrentTenant, ITenantSwitch
{
    private Guid _tenantId = tenantId;

    public bool FilterEnabled => true;

    public Guid? TenantId => _tenantId;

    public Guid? StampTenantId => _tenantId;

    public void Use(Guid tenantId)
    {
        _tenantId = tenantId;
    }
}
