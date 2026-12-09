using MediatR;
using Microsoft.EntityFrameworkCore;
using WTF.Api.Common.Extensions;
using WTF.Api.Common.Orders;
using WTF.Api.Common.Tenancy;
using WTF.Api.Features.Catalog;
using WTF.Api.Features.Customers.DTOs;
using WTF.Api.Features.Refunds.DTOs;
using WTF.Api.Features.Sync.DTOs;
using WTF.Domain.Data;

namespace WTF.Api.Features.Sync;

public record GetPosCatalogQuery : IRequest<PosCatalogDto>;

public class GetPosCatalogHandler(WTFDbContext db, IHttpContextAccessor httpContextAccessor, ITenantFeatures tenantFeatures) : IRequestHandler<GetPosCatalogQuery, PosCatalogDto>
{
    public async Task<PosCatalogDto> Handle(GetPosCatalogQuery request, CancellationToken cancellationToken)
    {
        var branchId = await BranchPriceLookup.BranchForNewOrderAsync(db, null, cancellationToken);
        var products = await PosCatalogLoader.LoadProductsAsync(db, httpContextAccessor, tenantFeatures, branchId, cancellationToken);
        var addOnsByProductId = await PosCatalogLoader.LoadAddOnsByProductIdAsync(
            db, httpContextAccessor, tenantFeatures, products, branchId, cancellationToken);
        var customers = await LoadCustomersAsync(cancellationToken);

        var lookups = await CatalogLookupLoader.LoadAsync(db, cancellationToken);

        var settings = await TenantSettingsLookup.LoadSeniorPwdAsync(db, cancellationToken);
        var voidApproval = await TenantSettingsLookup.LoadVoidApprovalAsync(db, cancellationToken);

        return new PosCatalogDto(
            products,
            addOnsByProductId,
            customers,
            DateTime.UtcNow,
            lookups,
            settings.Enabled,
            settings.VatRegistered,
            await LoadRefundReasonsAsync(cancellationToken),
            voidApproval.Mode,
            voidApproval.ExpiryMinutes);
    }

    private async Task<List<RefundReasonDto>> LoadRefundReasonsAsync(CancellationToken cancellationToken)
    {
        return await db.RefundReasons
            .AsNoTracking()
            .Where(r => r.IsActive)
            .OrderBy(r => r.SortOrder)
            .ThenBy(r => r.Name)
            .Select(r => new RefundReasonDto(r.Id, r.Name, r.RequiresNote, r.AppliesTo, r.SortOrder, r.IsActive, r.IsSystem))
            .ToListAsync(cancellationToken);
    }

    private async Task<List<CustomerDto>> LoadCustomersAsync(CancellationToken cancellationToken)
    {
        return await db.Customers
            .Where(c => c.IsActive)
            .Include(c => c.CustomerImage)
                .ThenInclude(ci => ci!.Image)
            .OrderBy(c => c.FirstName)
            .ThenBy(c => c.LastName)
            .Select(c => new CustomerDto(
                c.Id, c.FirstName, c.LastName, c.Address, c.IsActive,
                c.CreatedAt, c.CreatedBy, c.UpdatedAt, c.UpdatedBy,
                c.CustomerImage != null && c.CustomerImage.Image != null
                    ? UrlExtensions.ToAbsoluteUrl(httpContextAccessor, c.CustomerImage.Image.ImageUrl)
                    : null,
                c.AllowOrderingLink,
                c.ContactNumber))
            .ToListAsync(cancellationToken);
    }
}
