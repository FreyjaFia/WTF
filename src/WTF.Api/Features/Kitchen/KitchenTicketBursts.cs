using System.Collections.Concurrent;
using WTF.Calculations.Kitchen;

namespace WTF.Api.Features.Kitchen;

// Remembers when tickets started for each branch, so a backlog (an offline sync, a rush) can become one summary alert.
public sealed class KitchenTicketBursts(TimeProvider clock)
{
    private readonly ConcurrentDictionary<(Guid Tenant, Guid Branch), Queue<DateTimeOffset>> _recent = new();

    // Counts this ticket together with the ones that started in the last few seconds for the same branch.
    public int Record(Guid tenantId, Guid branchId)
    {
        var now = clock.GetUtcNow();
        var window = _recent.GetOrAdd((tenantId, branchId), _ => new Queue<DateTimeOffset>());
        lock (window)
        {
            while (window.Count > 0 && now - window.Peek() > TimeSpan.FromSeconds(KitchenAlertRules.BurstSeconds))
            {
                window.Dequeue();
            }

            window.Enqueue(now);
            return window.Count;
        }
    }
}
