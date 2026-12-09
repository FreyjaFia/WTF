using WTF.Calculations.Orders;
using WTF.Domain.Entities;
using WTF.Tests.Infrastructure;

namespace WTF.Tests.Features.Orders;

internal static class RefundSeed
{
    private static int _nextReasonId = 500;

    public static int Reason(
        string dbName,
        string name = "Wrong order made",
        bool requiresNote = false,
        byte appliesTo = RefundRules.AppliesToBoth,
        bool active = true,
        bool system = false,
        int sortOrder = 10)
    {
        using var db = TestDb.Create(dbName);
        var reason = new RefundReason
        {
            Id = Interlocked.Increment(ref _nextReasonId),
            Name = name,
            RequiresNote = requiresNote,
            AppliesTo = appliesTo,
            IsActive = active,
            IsSystem = system,
            SortOrder = sortOrder,
            CreatedAt = DateTime.UtcNow
        };
        db.RefundReasons.Add(reason);
        db.SaveChanges();
        return reason.Id;
    }
}
