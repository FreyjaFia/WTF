using MediatR;
using Microsoft.EntityFrameworkCore;
using WTF.Api.Features.Inventory.Waste.DTOs;
using WTF.Domain.Data;

namespace WTF.Api.Features.Inventory.Waste;

public record GetPosWasteItemsQuery : IRequest<List<PosWasteItemDto>>;

public class GetPosWasteItemsHandler(WTFDbContext db) : IRequestHandler<GetPosWasteItemsQuery, List<PosWasteItemDto>>
{
    public async Task<List<PosWasteItemDto>> Handle(GetPosWasteItemsQuery request, CancellationToken cancellationToken)
    {
        var active = db.ActiveBranchId;
        return await db.Items.AsNoTracking()
            .Where(i => i.IsActive && (active == null || !i.ItemBranchStocks.Any(s => s.BranchId == active && !s.IsStocked)))
            .OrderBy(i => i.Name)
            .Select(i => new PosWasteItemDto(
                i.Id,
                i.Name,
                i.UnitName,
                i.StockUnitName,
                i.UnitsPerStockUnit,
                i.ItemBranchStocks.Sum(s => s.CurrentQuantity),
                i.AllowNegativeStock,
                i.WasteApprovalLimit))
            .ToListAsync(cancellationToken);
    }
}
