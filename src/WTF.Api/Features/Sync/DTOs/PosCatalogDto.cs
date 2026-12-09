using WTF.Api.Features.Catalog.DTOs;
using WTF.Api.Features.Customers.DTOs;
using WTF.Api.Features.Products.DTOs;
using WTF.Api.Features.Refunds.DTOs;

namespace WTF.Api.Features.Sync.DTOs;

public record PosCatalogDto(
    List<ProductDto> Products,
    Dictionary<Guid, List<AddOnGroupDto>> AddOnsByProductId,
    List<CustomerDto> Customers,
    DateTime SyncedAt,
    CatalogLookupsDto? Lookups = null,
    bool SeniorPwdEnabled = false,
    bool VatRegistered = false,
    List<RefundReasonDto>? RefundReasons = null,
    int VoidApprovalMode = 0,
    int VoidRequestExpiryMinutes = 720
);
