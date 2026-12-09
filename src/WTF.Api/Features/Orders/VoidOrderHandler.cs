using MediatR;
using WTF.Api.Common.Extensions;
using WTF.Api.Features.Orders.DTOs;

namespace WTF.Api.Features.Orders;

public record VoidOrderCommand(
    Guid Id,
    string? Note = null,
    IReadOnlyList<Guid>? NotReturnedLineIds = null,
    int? ReasonId = null,
    ManagerCredentials? Approval = null) : IRequest<OrderDto?>;

public class VoidOrderHandler(IHttpContextAccessor httpContextAccessor, IOrderVoider voider, IVoidApprovalGate gate)
    : IRequestHandler<VoidOrderCommand, OrderDto?>
{
    public async Task<OrderDto?> Handle(VoidOrderCommand request, CancellationToken cancellationToken)
    {
        var userId = httpContextAccessor.HttpContext!.User.GetUserId();
        var approval = await gate.ResolveAsync(request.Id, userId, request.Approval, cancellationToken);

        return await voider.VoidAsync(
            request.Id,
            userId,
            new OrderVoidRequest(
                request.ReasonId,
                request.Note,
                request.NotReturnedLineIds,
                approval.ApprovedBy,
                approval.ApprovedAt,
                approval.Mode),
            cancellationToken);
    }
}
