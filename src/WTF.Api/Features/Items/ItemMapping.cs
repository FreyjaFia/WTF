using WTF.Api.Features.Inventory;
using WTF.Api.Features.Items.DTOs;
using WTF.Calculations.Inventory;
using WTF.Domain.Entities;

namespace WTF.Api.Features.Items;

internal static class ItemMapping
{
    public static ItemDto ToDto(Item item, StockMovementLookups? lookups = null)
    {
        return new ItemDto(
            item.Id,
            item.Name,
            item.Sku,
            item.Barcode,
            item.UnitName,
            item.StockUnitName,
            item.UnitsPerStockUnit,
            item.QuantityOnHand,
            item.CostPrice,
            item.WarningQuantity,
            item.CriticalQuantity,
            item.IsActive,
            item.AllowNegativeStock,
            item.WasteApprovalLimit,
            item.CreatedAt,
            item.CreatedBy,
            item.UpdatedAt,
            item.UpdatedBy,
            item.ItemPriceHistories
                .OrderByDescending(h => h.UpdatedAt)
                .Select(h => new ItemPriceHistoryDto(
                    h.Id,
                    h.ItemId,
                    h.OldPrice,
                    h.NewPrice,
                    h.UpdatedAt,
                    h.UpdatedBy,
                    $"{h.UpdatedByNavigation.FirstName} {h.UpdatedByNavigation.LastName}".Trim()))
                .ToList(),
            item.ProductItemLinkItems
                .OrderBy(l => l.Product.Name)
                .Select(l => new ProductItemLinkDto(
                    l.Id,
                    l.ProductId,
                    l.Product.Name,
                    l.Product.Code,
                    l.ItemId,
                    l.QuantityPerSale,
                    l.IsActive,
                    l.Product.IsActive,
                    l.AllowancePercent,
                    l.ReplacesItemId,
                    l.ReplacesItem?.Name))
                .ToList(),
            item.StockMovements
                .OrderByDescending(m => m.CreatedAt)
                .Select(m => StockMovementMapping.ToDto(m, lookups ?? StockMovementLookups.Empty))
                .ToList(),
            item.AverageCost,
            item.YieldPercent,
            CostRules.UsableCost(CostRules.MovementCost(item.AverageCost, item.CostPrice), item.YieldPercent),
            [.. BranchStocks(item, item.ItemBranchStocks)],
            item.ParLevel);
    }

    public static IEnumerable<ItemBranchStockDto> BranchStocks(Item item, IEnumerable<ItemBranchStock> stocks)
    {
        return stocks
            .OrderByDescending(s => s.Branch.IsMain)
            .ThenBy(s => s.Branch.Name)
            .Select(s => new ItemBranchStockDto(
                s.BranchId,
                s.Branch.Code,
                s.Branch.Name,
                s.CurrentQuantity,
                StockRules.StatusFor(s.CurrentQuantity, s.WarningQuantity ?? item.WarningQuantity, s.CriticalQuantity ?? item.CriticalQuantity).ToString().ToLowerInvariant(),
                s.WarningQuantity,
                s.CriticalQuantity,
                s.ParLevel,
                s.CostPrice,
                s.IsStocked));
    }
}
