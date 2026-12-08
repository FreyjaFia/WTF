using MediatR;
using Microsoft.EntityFrameworkCore;
using WTF.Api.Common.Extensions;
using WTF.Api.Common.Orders;
using WTF.Api.Common.Tenancy;
using WTF.Api.Common.Time;
using WTF.Api.Features.Catalog;
using WTF.Api.Features.OrderLinks.DTOs;
using WTF.Api.Features.Orders;
using WTF.Api.Features.Products.DTOs;
using WTF.Api.Features.Sync;
using WTF.Domain.Data;

namespace WTF.Api.Features.OrderLinks;

public record GetPublicOrderLinkQuery(string Token) : IRequest<PublicOrderLinkDto?>;

public class GetPublicOrderLinkHandler(WTFDbContext db, IHttpContextAccessor httpContextAccessor, ITenantFeatures tenantFeatures)
    : IRequestHandler<GetPublicOrderLinkQuery, PublicOrderLinkDto?>
{
    // Opening the page repeatedly should not write to the database every time.
    private static readonly TimeSpan LastUsedGranularity = TimeSpan.FromMinutes(1);

    public async Task<PublicOrderLinkDto?> Handle(GetPublicOrderLinkQuery request, CancellationToken cancellationToken)
    {
        var access = await OrderLinkAccess.ResolveAsync(db, request.Token, cancellationToken, tenantFeatures: tenantFeatures);
        if (access == null)
        {
            return null;
        }

        var now = DateTime.UtcNow;
        if (!access.Link.LastUsedAt.HasValue || now - access.Link.LastUsedAt.Value >= LastUsedGranularity)
        {
            access.Link.LastUsedAt = now;
            await db.SaveChangesAsync(cancellationToken);
        }

        var products = await PosCatalogLoader.LoadProductsAsync(db, httpContextAccessor, tenantFeatures, access.Link.BranchId, cancellationToken);
        var addOns = await PosCatalogLoader.LoadAddOnsByProductIdAsync(
            db, httpContextAccessor, tenantFeatures, products, access.Link.BranchId, cancellationToken);

        var deals = await LoadDealsAsync(products, cancellationToken);

        // The customer's own profile picture, so the page can show who it is ordering for.
        var imageUrl = await db.CustomerImages
            .Where(ci => ci.CustomerId == access.Customer.Id)
            .Select(ci => ci.Image.ImageUrl)
            .FirstOrDefaultAsync(cancellationToken);

        // The branch is only named once the shop has more than one, so a single-branch shop's page stays as it is.
        var branch = await OrderLabelLookup.IsMultiBranchAsync(db, cancellationToken)
            ? await db.Branches.IgnoreQueryFilters([WTFDbContext.BranchFilterName])
                .AsNoTracking()
                .Where(b => b.Id == access.Link.BranchId)
                .Select(b => new { b.Name, b.Code })
                .FirstOrDefaultAsync(cancellationToken)
            : null;

        return new PublicOrderLinkDto(
            access.Customer.FirstName,
            access.Customer.Address,
            access.Customer.ContactNumber,
            UrlExtensions.ToAbsoluteUrl(httpContextAccessor, imageUrl),
            access.Link.ExpiresAt,
            new PublicCatalogDto(
                [.. products.Select(ToPublic)],
                addOns.ToDictionary(
                    pair => pair.Key,
                    pair => pair.Value
                        .Select(group => new PublicAddOnGroupDto(
                            (int)group.Type, group.DisplayName, [.. group.Options.Select(ToPublic)], group.IsRequired, group.MinSelect, group.MaxSelect, group.DefaultAddOnId))
                        .ToList()),
                deals,
                await CatalogLookupLoader.LoadAsync(db, cancellationToken)),
            branch?.Name,
            branch?.Code);
    }


    // The discounts that are on right now, so the customer's cart can show the price the shop will charge. Only for
    // products the page can actually show, and never one that has run out of uses.
    private async Task<List<PublicDealDto>> LoadDealsAsync(
        List<ProductDto> products, CancellationToken cancellationToken)
    {
        var loaded = await DiscountRuleLoader.LoadAsync(
            db,
            DateTime.UtcNow,
            RequestTimeZone.ResolveFromRequest(httpContextAccessor),
            null,
            cancellationToken,
            tenantFeatures);

        var shown = products.Select(p => p.Id).ToHashSet();

        // Rules of one promotion share its limits, so the page needs to know which belong together. An opaque key, never
        // the promotion's id.
        var groupKeys = new Dictionary<Guid, string>();

        return [.. loaded.RulesByProductId
            .Where(pair => shown.Contains(pair.Key))
            .SelectMany(pair => pair.Value.Select(rule => (ProductId: pair.Key, Rule: rule)))
            .Select(x => (x.ProductId, x.Rule, Remaining: loaded.Budget.Remaining(x.Rule.PromotionId)))
            .Where(x => x.Remaining != 0)
            .Select(x => new PublicDealDto(
                x.ProductId,
                x.Rule.FixedPrice,
                x.Rule.PercentOff,
                [.. x.Rule.RequiredAddOns.Select(a => new PublicDealAddOnDto(a.AddOnProductId, a.Quantity))],
                x.Remaining,
                x.Rule.MaxPerOrder,
                x.Rule.PromotionId is { } promotionId
                    ? groupKeys.TryGetValue(promotionId, out var key) ? key : groupKeys[promotionId] = $"g{groupKeys.Count}"
                    : null))];
    }

    private static PublicProductDto ToPublic(ProductDto product) => new(
        product.Id,
        product.Name,
        product.Description,
        product.EffectivePrice,
        (int)product.Category,
        product.SubCategory.HasValue ? (int)product.SubCategory.Value : null,
        product.ImageUrl,
        product.AddOnCount);
}
