using System.Collections.Generic;
using System;

namespace WTF.Domain.Entities;

public partial class Product
{
    public Guid Id { get; set; }

    public string Name { get; set; } = null!;

    public decimal Price { get; set; }

    public int CategoryId { get; set; }

    public bool IsAddOn { get; set; }

    public bool IsActive { get; set; }

    public DateTime CreatedAt { get; set; }

    public Guid CreatedBy { get; set; }

    public DateTime? UpdatedAt { get; set; }

    public Guid? UpdatedBy { get; set; }

    public string? Description { get; set; }

    public string Code { get; set; } = null!;

    public int? SubCategoryId { get; set; }

    public decimal SuppliesCost { get; set; }

    public Guid TenantId { get; set; }

    public bool IsSeniorPwdEligible { get; set; }

    public string? TemplateKey { get; set; }

    public virtual ProductCategory Category { get; set; } = null!;

    public virtual User CreatedByNavigation { get; set; } = null!;

    public virtual ICollection<DiscountedProductPromotionAddOn> DiscountedProductPromotionAddOns { get; set; } = new List<DiscountedProductPromotionAddOn>();

    public virtual ICollection<DiscountedProductPromotion> DiscountedProductPromotions { get; set; } = new List<DiscountedProductPromotion>();

    public virtual ICollection<FixedBundlePromotionItemAddOn> FixedBundlePromotionItemAddOns { get; set; } = new List<FixedBundlePromotionItemAddOn>();

    public virtual ICollection<FixedBundlePromotionItem> FixedBundlePromotionItems { get; set; } = new List<FixedBundlePromotionItem>();

    public virtual ICollection<MixMatchPromotionProductAddOn> MixMatchPromotionProductAddOns { get; set; } = new List<MixMatchPromotionProductAddOn>();

    public virtual ICollection<MixMatchPromotionProduct> MixMatchPromotionProducts { get; set; } = new List<MixMatchPromotionProduct>();

    public virtual ICollection<OrderItem> OrderItems { get; set; } = new List<OrderItem>();

    public virtual ICollection<ProductAddOn> ProductAddOnAddOns { get; set; } = new List<ProductAddOn>();

    public virtual ICollection<ProductAddOn> ProductAddOnProducts { get; set; } = new List<ProductAddOn>();

    public virtual ICollection<ProductBranchPrice> ProductBranchPrices { get; set; } = new List<ProductBranchPrice>();

    public virtual ICollection<ProductBranch> ProductBranches { get; set; } = new List<ProductBranch>();

    public virtual ProductImage? ProductImage { get; set; }

    public virtual ICollection<ProductItemLink> ProductItemLinks { get; set; } = new List<ProductItemLink>();

    public virtual ICollection<ProductPriceHistory> ProductPriceHistories { get; set; } = new List<ProductPriceHistory>();

    public virtual ICollection<ProductSizeAmount> ProductSizeAmountProducts { get; set; } = new List<ProductSizeAmount>();

    public virtual ICollection<ProductSizeAmount> ProductSizeAmountSizeProducts { get; set; } = new List<ProductSizeAmount>();

    public virtual ICollection<StockMovement> StockMovements { get; set; } = new List<StockMovement>();

    public virtual ProductSubCategory? SubCategory { get; set; }

    public virtual Tenant Tenant { get; set; } = null!;

    public virtual User? UpdatedByNavigation { get; set; }
}
