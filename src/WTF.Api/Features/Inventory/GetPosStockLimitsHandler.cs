using MediatR;
using Microsoft.EntityFrameworkCore;
using WTF.Api.Common.Tenancy;
using WTF.Api.Features.Inventory.DTOs;
using WTF.Calculations.Inventory;
using WTF.Calculations.Subscriptions;
using WTF.Domain.Data;

namespace WTF.Api.Features.Inventory;

public record GetPosStockLimitsQuery : IRequest<PosStockLimitsDto>;

// What the register needs to tell a cashier, before payment, that a cart cannot be sold: only the items that block sales
// when they run short (active, "allow sales below zero" off), their balances and which products take them. Everything else
// about stock stays with the stock roles.
public class GetPosStockLimitsHandler(WTFDbContext db, ITenantFeatures tenantFeatures) : IRequestHandler<GetPosStockLimitsQuery, PosStockLimitsDto>
{
    public async Task<PosStockLimitsDto> Handle(GetPosStockLimitsQuery request, CancellationToken cancellationToken)
    {
        if (!await tenantFeatures.HasFeatureAsync(db, PlanFeatures.Inventory, cancellationToken))
        {
            return new PosStockLimitsDto([], [], DateTime.UtcNow, []);
        }

        // An ingredient the branch does not carry never limits a sale.
        var active = db.ActiveBranchId;
        var items = await db.Items
            .AsNoTracking()
            .Where(item => item.IsActive && !item.AllowNegativeStock && (active == null || !item.ItemBranchStocks.Any(s => s.BranchId == active && !s.IsStocked)))
            .OrderBy(item => item.Name)
            .Select(item => new { item.Id, item.Name, item.UnitName, CurrentQuantity = item.ItemBranchStocks.Sum(s => s.CurrentQuantity) })
            .ToListAsync(cancellationToken);

        var itemIds = items.Select(item => item.Id).ToList();
        var links = await db.ProductItemLinks
            .AsNoTracking()
            .Where(link => link.IsActive
                           && (itemIds.Contains(link.ItemId) || (link.ReplacesItemId != null && itemIds.Contains(link.ReplacesItemId.Value))))
            .Select(link => new { link.ProductId, link.ItemId, link.QuantityPerSale, link.AllowancePercent, link.ReplacesItemId })
            .ToListAsync(cancellationToken);

        var sizeAmounts = await db.ProductSizeAmounts
            .AsNoTracking()
            .Where(amount => amount.IsActive && itemIds.Contains(amount.ItemId))
            .Select(amount => new StockLimitSizeAmountDto(amount.ProductId, amount.SizeProductId, amount.ItemId, amount.Quantity))
            .ToListAsync(cancellationToken);

        return new PosStockLimitsDto(
            [.. items.Select(item => new StockLimitItemDto(
                item.Id, item.Name, InventoryUnitLabels.Abbreviate(item.UnitName), item.CurrentQuantity))],
            [.. links.Select(link => new StockLimitLinkDto(
                link.ProductId,
                link.ItemId,
                CostRules.EffectiveQuantity(link.QuantityPerSale, link.AllowancePercent),
                link.ReplacesItemId))],
            DateTime.UtcNow,
            sizeAmounts);
    }
}
