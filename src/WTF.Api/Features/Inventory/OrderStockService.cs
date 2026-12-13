using Microsoft.EntityFrameworkCore;
using System.Globalization;
using WTF.Api.Common.Tenancy;
using WTF.Api.Features.Audit.Enums;
using WTF.Api.Services;
using WTF.Calculations.Inventory;
using WTF.Calculations.Subscriptions;
using WTF.Domain.Data;
using WTF.Domain.Entities;

namespace WTF.Api.Features.Inventory;

public record StockDeductionOptions(bool BlockWhenShort = true, bool IsCorrection = false);

public record StockShortfallNote(Guid ItemId, string ItemName, string Unit, decimal Before, decimal Needed);

public record StockDeductionResult(List<string> Warnings, List<StockShortfallNote>? Shortfalls = null)
{
    public static StockDeductionResult None => new([]);
}

public interface IOrderStockService
{
    Task<StockDeductionResult> DeductForOrderAsync(
        Guid orderId, Guid userId, StockDeductionOptions options, CancellationToken cancellationToken);

    Task WasteForOrderAsync(Guid orderId, Guid userId, string note, CancellationToken cancellationToken);

    Task RestoreForOrderAsync(
        Guid orderId, Guid userId, IReadOnlySet<Guid> notReturnedLineIds, CancellationToken cancellationToken);
}

public class OrderStockService(WTFDbContext db, IAuditService auditService, IStockAlertService stockAlerts, ITenantFeatures tenantFeatures) : IOrderStockService
{
    private const string NotResaleableNote = "Refunded, not resaleable";
    private const string BelowZeroNote = "Balance went below zero";

    // A plan without inventory keeps selling: the order saves, no stock moves and balances stay where they were.
    private Task<bool> IsInventoryOnAsync(CancellationToken cancellationToken) =>
        tenantFeatures.HasFeatureAsync(db, PlanFeatures.Inventory, cancellationToken);

    public async Task<StockDeductionResult> DeductForOrderAsync(
        Guid orderId, Guid userId, StockDeductionOptions options, CancellationToken cancellationToken)
    {
        if (!await IsInventoryOnAsync(cancellationToken))
        {
            return StockDeductionResult.None;
        }

        var branchId = await LoadBranchIdAsync(orderId, cancellationToken);
        var (required, skipped) = await LoadRequiredAsync(orderId, cancellationToken);
        var taken = await LoadTakenAsync(orderId, cancellationToken);

        // A branch that does not carry an ingredient does not track it: the sale never fails because of that, it just takes nothing.
        var notStocked = await StockedAt.NotStockedItemIdsAsync(db, branchId, required.Select(r => r.ItemId).Concat(taken.Select(t => t.ItemId)), cancellationToken);
        if (notStocked.Count > 0)
        {
            required = required.Where(r => !notStocked.Contains(r.ItemId)).ToList();
            taken = taken.Where(t => !notStocked.Contains(t.ItemId)).ToList();
        }

        // A product still on the order whose link has since been switched off keeps what it already took.
        var productsOnOrder = (await LoadLinesAsync(orderId, cancellationToken)).Select(line => line.ProductId).ToHashSet();
        var requiredKeys = required.Select(r => (r.ItemId, r.ProductId)).ToHashSet();
        var kept = taken
            .Where(t => productsOnOrder.Contains(t.ProductId) && !requiredKeys.Contains((t.ItemId, t.ProductId)))
            .ToHashSet();
        var changes = StockRules.Reconcile(required, taken.Except(kept).ToList());

        if (changes.Count == 0 || (options.IsCorrection && taken.Count == 0 && await IsBeforeStockTrackingAsync(orderId, branchId, cancellationToken)))
        {
            return new StockDeductionResult(skipped);
        }

        var items = await LoadItemsAsync(changes.Select(c => c.ItemId), cancellationToken);
        var warnings = new List<string>(skipped);
        var written = new List<object>();
        var now = DateTime.UtcNow;
        var tick = 0;
        var shortfalls = new List<StockShortfallNote>();
        var noteShortfalls = !options.BlockWhenShort && await InventoryInPlanAsync(cancellationToken);

        foreach (var itemChanges in changes.GroupBy(c => c.ItemId).OrderBy(group => group.Key))
        {
            var item = items[itemChanges.Key];
            var net = itemChanges.Sum(c => c.Quantity);
            var applied = await StockBalance.ApplyAsync(db, item.Id, branchId, net, !options.BlockWhenShort, cancellationToken)
                ?? throw new InvalidOperationException(await ShortMessageAsync(item, branchId, -net, cancellationToken));

            if (noteShortfalls && net < 0m && applied.Before < -net)
            {
                shortfalls.Add(new StockShortfallNote(item.Id, item.Name, InventoryUnitLabels.Abbreviate(item.UnitName), applied.Before, -net));
            }

            var settings = await BranchItemSettings.LoadAsync(db, item, branchId, cancellationToken);

            var running = applied.Before;
            foreach (var change in itemChanges)
            {
                var after = running + change.Quantity;
                db.StockMovements.Add(new StockMovement
                {
                    ItemId = item.Id,
                    BranchId = branchId,
                    ProductId = change.ProductId,
                    OrderItemId = change.OrderLineId,
                    MovementType = change.Quantity < 0 ? StockMovementTypes.Sale : StockMovementTypes.SaleVoid,
                    QuantityDelta = change.Quantity,
                    QuantityBefore = running,
                    QuantityAfter = after,
                    UnitCost = settings.UnitCost,
                    ReferenceType = StockMovementTypes.OrderReference,
                    ReferenceId = orderId,
                    Notes = after < 0 && change.Quantity < 0 ? BelowZeroNote : null,
                    CreatedAt = now.AddTicks(tick++),
                    CreatedBy = userId
                });
                written.Add(new { item.Name, change.ProductId, change.Quantity, Before = running, After = after });
                running = after;
            }

            if (net < 0)
            {
                var warning = WarningFor(item, settings, applied.After);
                if (warning is not null)
                {
                    warnings.Add(warning);
                }
            }
        }

        await db.SaveChangesAsync(cancellationToken);
        await stockAlerts.EvaluateAsync(changes.Select(c => c.ItemId), branchId, cancellationToken);

        await auditService.LogAsync(
            AuditAction.OrderStockDeducted,
            AuditEntityType.Order,
            orderId.ToString(),
            newValues: new { Movements = written },
            userId: userId,
            cancellationToken: cancellationToken);

        return new StockDeductionResult(warnings, shortfalls);
    }

    public async Task WasteForOrderAsync(Guid orderId, Guid userId, string note, CancellationToken cancellationToken)
    {
        if (!await IsInventoryOnAsync(cancellationToken))
        {
            return;
        }

        var branchId = await LoadBranchIdAsync(orderId, cancellationToken);
        var (required, _) = await LoadRequiredAsync(orderId, cancellationToken);
        var taken = await LoadTakenAsync(orderId, cancellationToken);
        var changes = StockRules.Reconcile(required, taken);
        if (changes.Count == 0)
        {
            return;
        }

        var items = await LoadItemsAsync(changes.Select(c => c.ItemId), cancellationToken);
        var written = new List<object>();
        var now = DateTime.UtcNow;
        var tick = 0;

        foreach (var itemChanges in changes.GroupBy(c => c.ItemId).OrderBy(group => group.Key))
        {
            var item = items[itemChanges.Key];
            var net = itemChanges.Sum(c => c.Quantity);
            var applied = await StockBalance.ApplyAsync(db, item.Id, branchId, net, true, cancellationToken)
                ?? throw new InvalidOperationException($"The item {item.Name} was not found.");

            var settings = await BranchItemSettings.LoadAsync(db, item, branchId, cancellationToken);

            var running = applied.Before;
            foreach (var change in itemChanges)
            {
                var after = running + change.Quantity;
                db.StockMovements.Add(new StockMovement
                {
                    ItemId = item.Id,
                    BranchId = branchId,
                    ProductId = change.ProductId,
                    OrderItemId = change.OrderLineId,
                    MovementType = StockMovementTypes.Waste,
                    QuantityDelta = change.Quantity,
                    QuantityBefore = running,
                    QuantityAfter = after,
                    UnitCost = settings.UnitCost,
                    ReferenceType = StockMovementTypes.OrderReference,
                    ReferenceId = orderId,
                    Notes = note,
                    CreatedAt = now.AddTicks(tick++),
                    CreatedBy = userId
                });
                written.Add(new { item.Name, change.ProductId, change.Quantity, Before = running, After = after });
                running = after;
            }
        }

        await db.SaveChangesAsync(cancellationToken);
        await stockAlerts.EvaluateAsync(changes.Select(c => c.ItemId), branchId, cancellationToken);

        await auditService.LogAsync(
            AuditAction.OrderStockWasted,
            AuditEntityType.Order,
            orderId.ToString(),
            newValues: new { Movements = written },
            userId: userId,
            cancellationToken: cancellationToken);
    }

    public async Task RestoreForOrderAsync(
        Guid orderId, Guid userId, IReadOnlySet<Guid> notReturnedLineIds, CancellationToken cancellationToken)
    {
        if (!await IsInventoryOnAsync(cancellationToken))
        {
            return;
        }

        var branchId = await LoadBranchIdAsync(orderId, cancellationToken);
        var taken = await LoadTakenAsync(orderId, cancellationToken);
        if (taken.Count == 0)
        {
            return;
        }

        var weights = await LoadWeightsAsync(orderId, notReturnedLineIds, cancellationToken);
        var items = await LoadItemsAsync(taken.Select(t => t.ItemId), cancellationToken);
        var written = new List<object>();
        var now = DateTime.UtcNow;
        var tick = 0;

        foreach (var itemTaken in taken.GroupBy(t => t.ItemId).OrderBy(group => group.Key))
        {
            var item = items[itemTaken.Key];
            var rows = new List<(StockChange Change, string Type, string? Note)>();
            foreach (var change in itemTaken)
            {
                weights.TryGetValue(change.ProductId, out var weight);
                var returned = weight.Total <= 0m
                    ? change.Quantity
                    : StockRules.ReturnedShare(change.Quantity, weight.Returned, weight.Total);
                var notReturned = StockRules.Round(change.Quantity - returned);

                rows.Add((change with { Quantity = change.Quantity }, StockMovementTypes.SaleVoid, null));
                if (notReturned > 0m)
                {
                    rows.Add((change with { Quantity = -notReturned }, StockMovementTypes.Waste, NotResaleableNote));
                }
            }

            var net = rows.Sum(row => row.Change.Quantity);
            var applied = await StockBalance.ApplyAsync(db, item.Id, branchId, net, true, cancellationToken)
                ?? throw new InvalidOperationException($"The item {item.Name} was not found.");

            var settings = await BranchItemSettings.LoadAsync(db, item, branchId, cancellationToken);

            var running = applied.Before;
            foreach (var (change, type, note) in rows)
            {
                var after = running + change.Quantity;
                db.StockMovements.Add(new StockMovement
                {
                    ItemId = item.Id,
                    BranchId = branchId,
                    ProductId = change.ProductId,
                    OrderItemId = change.OrderLineId,
                    MovementType = type,
                    QuantityDelta = change.Quantity,
                    QuantityBefore = running,
                    QuantityAfter = after,
                    UnitCost = settings.UnitCost,
                    ReferenceType = StockMovementTypes.OrderReference,
                    ReferenceId = orderId,
                    Notes = note,
                    CreatedAt = now.AddTicks(tick++),
                    CreatedBy = userId
                });
                written.Add(new { item.Name, change.ProductId, type, change.Quantity, Before = running, After = after });
                running = after;
            }
        }

        await db.SaveChangesAsync(cancellationToken);
        await stockAlerts.EvaluateAsync(taken.Select(t => t.ItemId), branchId, cancellationToken);

        await auditService.LogAsync(
            AuditAction.OrderStockRestored,
            AuditEntityType.Order,
            orderId.ToString(),
            newValues: new { Movements = written },
            userId: userId,
            cancellationToken: cancellationToken);
    }

    private async Task<(List<StockRequirement> Required, List<string> Skipped)> LoadRequiredAsync(Guid orderId, CancellationToken cancellationToken)
    {
        var lines = await LoadLinesAsync(orderId, cancellationToken);
        var productIds = lines.Select(line => line.ProductId).Distinct().ToList();

        var activeLinks = await db.ProductItemLinks
            .AsNoTracking()
            .Where(link => link.IsActive && productIds.Contains(link.ProductId))
            .Select(link => new { link.ProductId, link.ItemId, link.QuantityPerSale, link.AllowancePercent, link.ReplacesItemId, ItemName = link.Item.Name, ItemIsActive = link.Item.IsActive })
            .ToListAsync(cancellationToken);

        // Links to inactive items stay in the list so a replacing add-on still replaces; their stock is dropped below.
        var links = activeLinks
            .Select(link => new StockLink(
                link.ProductId,
                link.ItemId,
                CostRules.EffectiveQuantity(link.QuantityPerSale, link.AllowancePercent),
                link.ReplacesItemId))
            .ToList();
        var inactiveItemIds = activeLinks.Where(link => !link.ItemIsActive).Select(link => link.ItemId).ToHashSet();

        // An inactive item takes no part in a sale (not even its blocking setting), so say so instead of skipping it silently.
        var skipped = activeLinks
            .Where(link => !link.ItemIsActive)
            .Select(link => link.ItemName)
            .Distinct()
            .OrderBy(name => name)
            .Select(name => $"{name} is inactive, so this sale did not take stock from it.")
            .ToList();

        var sizeAmounts = await db.ProductSizeAmounts
            .AsNoTracking()
            .Where(amount => amount.IsActive && productIds.Contains(amount.ProductId))
            .Select(amount => new StockSizeAmount(amount.ProductId, amount.SizeProductId, amount.ItemId, amount.Quantity))
            .ToListAsync(cancellationToken);

        var required = StockRules.Requirements(lines, links, sizeAmounts).Where(r => !inactiveItemIds.Contains(r.ItemId)).ToList();

        return (required, skipped);
    }

    // A shop whose plan has no inventory gets no stock notes at all (offline sync is never gated, so it never fails either).
    private async Task<bool> InventoryInPlanAsync(CancellationToken cancellationToken)
    {
        var plan = await tenantFeatures.GetAsync(db, db.StampTenantId ?? Guid.Empty, cancellationToken);
        return PlanFeatures.IsAllowed(PlanFeatures.Inventory, plan.Features);
    }

    private async Task<List<StockLine>> LoadLinesAsync(Guid orderId, CancellationToken cancellationToken)
    {
        return await db.OrderItems
            .AsNoTracking()
            .Where(oi => oi.OrderId == orderId)
            .Select(oi => new StockLine(oi.Id, oi.ParentOrderItemId, oi.ProductId, oi.Quantity))
            .ToListAsync(cancellationToken);
    }

    // What the order has taken so far, per item and product: sales count, restocks and corrections give back.
    private async Task<List<StockChange>> LoadTakenAsync(Guid orderId, CancellationToken cancellationToken)
    {
        var movements = await db.StockMovements
            .AsNoTracking()
            .Where(m => m.ReferenceType == StockMovementTypes.OrderReference
                        && m.ReferenceId == orderId
                        && m.ProductId != null
                        && (m.MovementType == StockMovementTypes.Sale || m.MovementType == StockMovementTypes.SaleVoid))
            .Select(m => new { m.ItemId, ProductId = m.ProductId!.Value, m.QuantityDelta })
            .ToListAsync(cancellationToken);

        return movements
            .GroupBy(m => (m.ItemId, m.ProductId))
            .Select(group => new StockChange(group.Key.ItemId, group.Key.ProductId, StockRules.Round(-group.Sum(m => m.QuantityDelta)), null))
            .Where(change => change.Quantity != 0m)
            .ToList();
    }

    // An order made before stock tracking started has no movements, so correcting it must not deduct it for the first time.
    private async Task<bool> IsBeforeStockTrackingAsync(Guid orderId, Guid branchId, CancellationToken cancellationToken)
    {
        var createdAt = await db.Orders
            .AsNoTracking()
            .Where(o => o.Id == orderId)
            .Select(o => o.CreatedAt)
            .FirstAsync(cancellationToken);

        var firstSale = await db.StockMovements
            .AsNoTracking()
            .Where(m => m.MovementType == StockMovementTypes.Sale && m.BranchId == branchId)
            .OrderBy(m => m.CreatedAt)
            .Select(m => (DateTime?)m.CreatedAt)
            .FirstOrDefaultAsync(cancellationToken);

        return firstSale is null || createdAt < firstSale;
    }

    private async Task<Dictionary<Guid, Item>> LoadItemsAsync(IEnumerable<Guid> itemIds, CancellationToken cancellationToken)
    {
        var ids = itemIds.Distinct().ToList();
        return await db.Items
            .AsNoTracking()
            .Where(item => ids.Contains(item.Id))
            .ToDictionaryAsync(item => item.Id, cancellationToken);
    }

    // Per product, how many units sit on lines that go back to the shelf (Returned) out of all units sold (Total).
    private async Task<Dictionary<Guid, (decimal Returned, decimal Total)>> LoadWeightsAsync(
        Guid orderId, IReadOnlySet<Guid> notReturnedLineIds, CancellationToken cancellationToken)
    {
        var lines = await LoadLinesAsync(orderId, cancellationToken);
        var lineById = lines.ToDictionary(line => line.LineId);
        var weights = new Dictionary<Guid, (decimal Returned, decimal Total)>();

        foreach (var line in lines)
        {
            var root = line.ParentLineId.HasValue && lineById.TryGetValue(line.ParentLineId.Value, out var parent) ? parent : line;
            var units = line.ParentLineId.HasValue ? (decimal)line.Quantity * root.Quantity : line.Quantity;
            var returnedUnits = notReturnedLineIds.Contains(root.LineId) ? 0m : units;
            weights.TryGetValue(line.ProductId, out var current);
            weights[line.ProductId] = (current.Returned + returnedUnits, current.Total + units);
        }

        return weights;
    }

    // The order decides where its stock comes from and goes back to, whoever (or whichever branch screen) touches it later.
    private async Task<Guid> LoadBranchIdAsync(Guid orderId, CancellationToken cancellationToken)
    {
        return await db.Orders
            .AsNoTracking()
            .Where(o => o.Id == orderId)
            .Select(o => o.BranchId)
            .FirstAsync(cancellationToken);
    }

    private async Task<string> ShortMessageAsync(Item item, Guid branchId, decimal needed, CancellationToken cancellationToken)
    {
        var balance = await StockBalance.QuantityAsync(db, item.Id, branchId, cancellationToken);
        var shortBy = StockRules.Shortfall(balance, needed);

        return $"Not enough {item.Name}: this order needs {Format(needed)} {InventoryUnitLabels.Abbreviate(item.UnitName)}, "
               + $"{Format(Math.Max(0m, balance))} {InventoryUnitLabels.Abbreviate(item.UnitName)} in stock (short by {Format(shortBy)} {InventoryUnitLabels.Abbreviate(item.UnitName)}).";
    }

    private static string? WarningFor(Item item, BranchItemSettings settings, decimal after)
    {
        if (after < 0m)
        {
            return $"{item.Name} is below zero: {Format(after)} {InventoryUnitLabels.Abbreviate(item.UnitName)}. Count it and correct the stock.";
        }

        return StockRules.StatusFor(after, settings.WarningQuantity, settings.CriticalQuantity) == StockStatus.Ok
            ? null
            : $"{item.Name} is running low: {Format(after)} {InventoryUnitLabels.Abbreviate(item.UnitName)} left.";
    }

    private static string Format(decimal quantity) => quantity.ToString("0.###", CultureInfo.InvariantCulture);
}
