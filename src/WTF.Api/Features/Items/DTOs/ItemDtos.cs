namespace WTF.Api.Features.Items.DTOs;

public record ItemDto(
    Guid Id,
    string Name,
    string? Sku,
    string? Barcode,
    string UnitName,
    string? StockUnitName,
    decimal? UnitsPerStockUnit,
    decimal CurrentQuantity,
    decimal? CostPrice,
    decimal? WarningQuantity,
    decimal? CriticalQuantity,
    bool IsActive,
    bool AllowNegativeStock,
    decimal? WasteApprovalLimit,
    DateTime CreatedAt,
    Guid CreatedBy,
    DateTime? UpdatedAt,
    Guid? UpdatedBy,
    List<ItemPriceHistoryDto> PriceHistory,
    List<ProductItemLinkDto> ProductLinks,
    List<StockMovementDto> RecentMovements,
    decimal? AverageCost = null,
    decimal YieldPercent = 100m,
    decimal? UsableCost = null,
    List<ItemBranchStockDto>? BranchStocks = null,
    decimal? ParLevel = null);

public record ItemBranchStockDto(
    Guid BranchId,
    string BranchCode,
    string BranchName,
    decimal Quantity,
    string Status,
    decimal? WarningQuantity = null,
    decimal? CriticalQuantity = null,
    decimal? ParLevel = null,
    decimal? CostPrice = null,
    bool IsStocked = true);

public record ItemBranchSettingInputDto(Guid BranchId, decimal? WarningQuantity, decimal? CriticalQuantity, decimal? ParLevel, decimal? CostPrice);

public record StockMovementDto(
    Guid Id,
    Guid ItemId,
    string MovementType,
    decimal QuantityDelta,
    decimal QuantityBefore,
    decimal QuantityAfter,
    decimal? UnitCost,
    string? ReferenceType,
    Guid? ReferenceId,
    string? Notes,
    DateTime CreatedAt,
    Guid CreatedBy,
    string CreatedByName,
    Guid? ProductId = null,
    string? ProductName = null,
    int? OrderNumber = null,
    Guid? BranchId = null,
    string? BranchCode = null);

public record PagedStockMovementsDto(List<StockMovementDto> Items, int TotalCount, int Page = 1, int PageSize = 25);
