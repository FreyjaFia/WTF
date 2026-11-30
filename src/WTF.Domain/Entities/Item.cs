using System;
using System.Collections.Generic;

namespace WTF.Domain.Entities;

public partial class Item
{
    public Guid Id { get; set; }

    public string Name { get; set; } = null!;

    public string? Sku { get; set; }

    public string? Barcode { get; set; }

    public string UnitName { get; set; } = null!;

    public string? StockUnitName { get; set; }

    public decimal? UnitsPerStockUnit { get; set; }

    public decimal CurrentQuantity { get; set; }

    public decimal? CostPrice { get; set; }

    public decimal? WarningQuantity { get; set; }

    public decimal? CriticalQuantity { get; set; }

    public bool IsActive { get; set; }

    public DateTime CreatedAt { get; set; }

    public Guid CreatedBy { get; set; }

    public DateTime? UpdatedAt { get; set; }

    public Guid? UpdatedBy { get; set; }

    public bool AllowNegativeStock { get; set; }

    public byte LastAlertStatus { get; set; }

    public decimal? WasteApprovalLimit { get; set; }

    public decimal? AverageCost { get; set; }

    public decimal YieldPercent { get; set; }

    public Guid TenantId { get; set; }

    public decimal? ParLevel { get; set; }

    public virtual User CreatedByNavigation { get; set; } = null!;

    public virtual ICollection<ItemAlertRecipient> ItemAlertRecipients { get; set; } = new List<ItemAlertRecipient>();

    public virtual ICollection<ItemBranchStock> ItemBranchStocks { get; set; } = new List<ItemBranchStock>();

    public virtual ICollection<ItemPriceHistory> ItemPriceHistories { get; set; } = new List<ItemPriceHistory>();

    public virtual ICollection<ItemSupplier> ItemSuppliers { get; set; } = new List<ItemSupplier>();

    public virtual ICollection<ProductItemLink> ProductItemLinkItems { get; set; } = new List<ProductItemLink>();

    public virtual ICollection<ProductItemLink> ProductItemLinkReplacesItems { get; set; } = new List<ProductItemLink>();

    public virtual ICollection<ProductSizeAmount> ProductSizeAmounts { get; set; } = new List<ProductSizeAmount>();

    public virtual ICollection<PurchaseOrderLine> PurchaseOrderLines { get; set; } = new List<PurchaseOrderLine>();

    public virtual ICollection<StockCountLine> StockCountLines { get; set; } = new List<StockCountLine>();

    public virtual ICollection<StockMovement> StockMovements { get; set; } = new List<StockMovement>();

    public virtual ICollection<StockReceiptLine> StockReceiptLines { get; set; } = new List<StockReceiptLine>();

    public virtual ICollection<StockTransferLine> StockTransferLines { get; set; } = new List<StockTransferLine>();

    public virtual ICollection<StockWaste> StockWastes { get; set; } = new List<StockWaste>();

    public virtual Tenant Tenant { get; set; } = null!;

    public virtual User? UpdatedByNavigation { get; set; }
}
