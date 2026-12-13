using MediatR;
using Microsoft.EntityFrameworkCore;
using WTF.Api.Common.Auth;
using WTF.Api.Common.Extensions;
using WTF.Api.Features.Audit.Enums;
using WTF.Api.Features.Branches;
using WTF.Api.Features.Inventory;
using WTF.Api.Features.Items.DTOs;
using WTF.Api.Features.Notifications;
using WTF.Api.Services;
using WTF.Calculations.Inventory;
using WTF.Domain.Data;
using WTF.Domain.Entities;

namespace WTF.Api.Features.Items;

public record SetItemStockedAtCommand(Guid ItemId, List<Guid> BranchIds) : IRequest<List<ItemBranchStockDto>?>;

public class SetItemStockedAtHandler(
    WTFDbContext db,
    IHttpContextAccessor httpContextAccessor,
    IAuditService auditService,
    IStockAlertService stockAlerts) : IRequestHandler<SetItemStockedAtCommand, List<ItemBranchStockDto>?>
{
    private const int MaxBranches = 100;

    public async Task<List<ItemBranchStockDto>?> Handle(SetItemStockedAtCommand request, CancellationToken cancellationToken)
    {
        var item = await db.Items.AsNoTracking().FirstOrDefaultAsync(i => i.Id == request.ItemId, cancellationToken);
        if (item is null)
        {
            return null;
        }

        if (request.BranchIds.Count > MaxBranches)
        {
            throw new InvalidOperationException("Too many branches.");
        }

        var wanted = request.BranchIds.Distinct().ToHashSet();
        var branches = await BranchRules.AllOfShop(db).Select(b => new { b.Id, b.Code, b.Name, b.IsActive }).ToListAsync(cancellationToken);
        if (wanted.Any(id => branches.All(b => b.Id != id)))
        {
            throw new InvalidOperationException("One or more branches were not found.");
        }

        var rows = await db.ItemBranchStocks
            .IgnoreQueryFilters([WTFDbContext.BranchFilterName])
            .Where(s => s.ItemId == item.Id)
            .ToDictionaryAsync(s => s.BranchId, cancellationToken);

        // The request speaks only for the branches the person may use. A branch they cannot see keeps what it has.
        var states = branches
            .Where(b => b.IsActive)
            .Select(b =>
            {
                var current = rows.GetValueOrDefault(b.Id)?.IsStocked ?? true;
                var mayUse = !db.BranchFilterEnabled || db.AllowedBranchIds.Contains(b.Id);
                return new
                {
                    Branch = b,
                    Row = rows.GetValueOrDefault(b.Id),
                    Stocked = current,
                    Wanted = mayUse ? wanted.Contains(b.Id) : current
                };
            })
            .ToList();

        // A closed branch keeps what it had: it is not part of the change.
        var changed = states.Where(s => s.Stocked != s.Wanted).ToList();
        if (changed.Count == 0)
        {
            return await SaveItemBranchSettingsHandler.LoadAsync(db, item, cancellationToken);
        }

        // All or nothing: one branch the person does not work in refuses the whole change.
        if (changed.Any(c => !db.MayWriteToBranch(c.Branch.Id)))
        {
            throw new ForbiddenActionException("You can only change where an item is stocked for the branches you work in.");
        }

        var wantedCodes = states.Where(s => s.Wanted).Select(s => s.Branch.Code).ToList();
        var verdict = StockedAtRules.Check(
            [.. states.Select(s => new StockedBranchState(s.Branch.Code, s.Stocked, s.Row?.CurrentQuantity ?? 0m))],
            wantedCodes);
        if (verdict.Problem == StockedAtProblem.NoBranch)
        {
            throw new InvalidOperationException("Pick at least one branch. An item that no branch carries should be made inactive instead.");
        }

        if (verdict.Problem == StockedAtProblem.HoldsStock)
        {
            var unit = InventoryUnitLabels.Abbreviate(item.UnitName);
            var amount = verdict.BlockingQuantity.ToString("0.###", System.Globalization.CultureInfo.InvariantCulture);
            throw new InvalidOperationException($"{verdict.BlockingCode} still holds {amount} {unit}. Move it or write it off first.");
        }

        var now = DateTime.UtcNow;
        foreach (var change in changed)
        {
            var on = change.Wanted;
            var row = change.Row;
            if (row is null)
            {
                row = new ItemBranchStock { TenantId = item.TenantId, ItemId = item.Id, BranchId = change.Branch.Id };
                db.ItemBranchStocks.Add(row);
            }

            row.IsStocked = on;
            row.UpdatedAt = now;
            if (!on)
            {
                // The alert state is reset and an open alert for it is closed, so nothing about it lingers in the bell.
                row.LastAlertStatus = 0;
                var key = StockAlertKey.For(item.Id, change.Branch.Id);
                var open = await db.Notifications
                    .Where(n => n.Kind == NotificationKinds.StockAlert && n.SubjectId == key && n.ReadAt == null)
                    .ToListAsync(cancellationToken);
                foreach (var notification in open)
                {
                    notification.ReadAt = now;
                }
            }
        }

        await db.SaveChangesAsync(cancellationToken);

        await auditService.LogAsync(
            action: AuditAction.ItemStockedAtChanged,
            entityType: AuditEntityType.Item,
            entityId: item.Id.ToString(),
            oldValues: new { item.Name, StockedAt = states.Where(s => s.Stocked).Select(s => s.Branch.Code).ToList() },
            newValues: new { item.Name, StockedAt = wantedCodes },
            userId: httpContextAccessor.HttpContext!.User.GetUserId(),
            cancellationToken: cancellationToken);

        await stockAlerts.EvaluateEverywhereAsync([item.Id], cancellationToken);

        return await SaveItemBranchSettingsHandler.LoadAsync(db, item, cancellationToken);
    }
}
