using MediatR;
using WTF.Api.Common.Auth;
using WTF.Api.Features.Auth;
using WTF.Api.Features.Onboarding;

namespace WTF.Api.Endpoints;

public static class OnboardingEndpoints
{
    public const string InviteLookupRateLimitPolicy = "onboarding-invite-policy";
    public const string InviteAcceptRateLimitPolicy = "onboarding-accept-policy";

    public record StarterMenuRequest(string Choice);

    public record AcceptInviteRequest(string Password);

    public static IEndpointRouteBuilder MapOnboarding(this IEndpointRouteBuilder app)
    {
        var publicGroup = app.MapGroup("/api/public/onboarding/invites/{token}")
            .AddEndpointFilter(async (context, next) =>
            {
                context.HttpContext.Response.Headers.CacheControl = "no-store";
                context.HttpContext.Response.Headers["Referrer-Policy"] = "no-referrer";
                return await next(context);
            });

        publicGroup.MapGet("/", async (string token, ISender sender) =>
            {
                var page = await sender.Send(new GetInvitePageQuery(token));
                return page is not null ? Results.Ok(page) : Results.NotFound();
            })
            .RequireRateLimiting(InviteLookupRateLimitPolicy);

        publicGroup.MapPost("/accept", async (string token, AcceptInviteRequest body, ISender sender) =>
            {
                try
                {
                    var login = await sender.Send(new AcceptInviteCommand(token, body?.Password ?? string.Empty));
                    return login is not null ? Results.Ok(login) : Results.NotFound();
                }
                catch (LoginLockedException)
                {
                    return Results.Json(new { message = "Too many tries. Please wait a few minutes and try again." }, statusCode: StatusCodes.Status429TooManyRequests);
                }
            })
            .RequireRateLimiting(InviteAcceptRateLimitPolicy);

        var group = app.MapGroup("/api/onboarding").RequireAuthorization(AppPolicies.BrandManage);

        group.MapGet("/", async (ISender sender) => Results.Ok(await sender.Send(new GetOnboardingQuery())));

        group.MapPost("/starter-menu", async (StarterMenuRequest body, ISender sender) =>
            Results.Ok(await sender.Send(new ApplyStarterMenuCommand(body?.Choice ?? string.Empty))));

        group.MapPost("/publish-menu", async (ISender sender) => Results.Ok(await sender.Send(new PublishMenuCommand())));

        group.MapPost("/steps/{key}/skip", async (string key, ISender sender) =>
            Results.Ok(await sender.Send(new SkipOnboardingStepCommand(key))));

        group.MapPost("/wizard-complete", async (ISender sender) => Results.Ok(await sender.Send(new CompleteWizardCommand())));

        group.MapPost("/dismiss", async (ISender sender) => Results.Ok(await sender.Send(new DismissOnboardingCommand(true))));

        group.MapPost("/restore", async (ISender sender) => Results.Ok(await sender.Send(new DismissOnboardingCommand(false))));

        return app;
    }
}
