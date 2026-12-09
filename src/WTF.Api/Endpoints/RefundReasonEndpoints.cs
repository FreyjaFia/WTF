using MediatR;
using WTF.Api.Common.Auth;
using WTF.Api.Features.Refunds;

namespace WTF.Api.Endpoints;

public static class RefundReasonEndpoints
{
    public static IEndpointRouteBuilder MapRefundReasons(this IEndpointRouteBuilder app)
    {
        var reasonGroup = app.MapGroup("/api/refund-reasons")
            .RequireAuthorization();

        reasonGroup.MapGet("/",
            async (bool? includeInactive, int? appliesTo, ISender sender) =>
            {
                var result = await sender.Send(new GetRefundReasonsQuery(includeInactive ?? false, appliesTo));
                return Results.Ok(result);
            })
            .RequireAuthorization(AppPolicies.RefundReasonsRead);

        reasonGroup.MapPost("/",
            async (RefundReasonRequest request, ISender sender) =>
            {
                var result = await sender.Send(new CreateRefundReasonCommand(request.Name, request.RequiresNote, request.AppliesTo, request.SortOrder));
                return Results.Ok(result);
            })
            .RequireAuthorization(AppPolicies.RefundReasonsManage);

        reasonGroup.MapPut("/{id:int}",
            async (int id, RefundReasonRequest request, ISender sender) =>
            {
                var result = await sender.Send(new UpdateRefundReasonCommand(id, request.Name, request.RequiresNote, request.AppliesTo, request.SortOrder));
                return result is not null ? Results.Ok(result) : Results.NotFound();
            })
            .RequireAuthorization(AppPolicies.RefundReasonsManage);

        reasonGroup.MapPost("/{id:int}/deactivate",
            async (int id, ISender sender) =>
            {
                var result = await sender.Send(new DeactivateRefundReasonCommand(id));
                return result is not null ? Results.Ok(result) : Results.NotFound();
            })
            .RequireAuthorization(AppPolicies.RefundReasonsManage);

        reasonGroup.MapPost("/{id:int}/restore",
            async (int id, ISender sender) =>
            {
                var result = await sender.Send(new RestoreRefundReasonCommand(id));
                return result is not null ? Results.Ok(result) : Results.NotFound();
            })
            .RequireAuthorization(AppPolicies.RefundReasonsManage);

        return app;
    }
}
