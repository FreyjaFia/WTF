using MediatR;
using Microsoft.AspNetCore.Mvc;
using System.Security.Claims;
using WTF.Api.Common.Auth.Permissions;
using WTF.Api.Common.Extensions;
using WTF.Api.Features.Auth;
using WTF.Api.Features.Auth.DTOs;
using WTF.Api.Features.Users;
using WTF.Api.Services;

namespace WTF.Api.Endpoints;

public static class AuthEndpoints
{
    public const string LoginRateLimitPolicy = "auth-login-policy";

    public static IEndpointRouteBuilder MapAuth(this IEndpointRouteBuilder app)
    {
        var authGroup = app.MapGroup("/api/auth");

        authGroup.MapPost("/login",
            async (LoginCommand loginCommand, ISender sender, HttpContext httpContext) =>
            {
                try
                {
                    var result = await sender.Send(loginCommand);
                    return result is not null ? Results.Ok(result) : Results.Json(new { code = "invalid_credentials" }, statusCode: StatusCodes.Status401Unauthorized);
                }
                catch (LoginLockedException locked)
                {
                    return LockedResult(httpContext, locked);
                }
            })
            .RequireRateLimiting(LoginRateLimitPolicy);

        authGroup.MapPost("/logout", async (RefreshTokenRequestDto request, IMediator mediator) =>
        {
            var result = await mediator.Send(new LogoutCommand(request.RefreshToken));

            if (!result)
            {
                return Results.BadRequest(new { Message = "Invalid refresh token" });
            }

            return Results.Ok(new { Message = "Logged out successfully" });
        });

        authGroup.MapPost("/refresh", async (RefreshTokenRequestDto request, IMediator mediator) =>
        {
            var result = await mediator.Send(new RefreshTokenCommand(request.RefreshToken));

            if (result is null)
            {
                return Results.Unauthorized();
            }

            return Results.Ok(result);
        });

        authGroup.MapPost("/validate", async (HttpRequest httpRequest, IMediator mediator) =>
        {
            var authHeader = httpRequest.Headers.Authorization.ToString();

            if (string.IsNullOrEmpty(authHeader) || !authHeader.StartsWith("Bearer "))
            {
                return Results.BadRequest(new { Message = "Invalid authorization header" });
            }

            var token = authHeader["Bearer ".Length..].Trim();
            var result = await mediator.Send(new ValidateTokenQuery(token));

            return Results.Ok(result);
        });

        // Change password (requires authentication)
        authGroup.MapPost("/change-password", async (ChangePasswordCommand command, IMediator mediator, HttpContext httpContext) =>
        {
            bool success;
            try
            {
                success = await mediator.Send(command);
            }
            catch (LoginLockedException locked)
            {
                return LockedResult(httpContext, locked);
            }

            if (!success)
            {
                return Results.BadRequest(new { Message = "Current password is invalid or user not found." });
            }

            return Results.Ok(new { Message = "Password changed successfully." });
        }).RequireAuthorization();

        authGroup.MapGet("/permissions", (ClaimsPrincipal user) =>
            Results.Ok(PermissionChecks.ForPrincipal(user).Order().ToList())).RequireAuthorization();

        // GET /api/auth/me - return current authenticated user info
        authGroup.MapGet("/me", async (IMediator mediator) =>
        {
            var result = await mediator.Send(new GetMeQuery());
            return result is not null ? Results.Ok(result) : Results.Unauthorized();
        }).RequireAuthorization();

        // PUT /api/auth/me - update current authenticated user profile
        authGroup.MapPut("/me", async (UpdateMeCommand command, IMediator mediator) =>
        {
            var success = await mediator.Send(command);
            return success ? Results.NoContent() : Results.Unauthorized();
        }).RequireAuthorization();

        // PUT /api/auth/me/image - update current authenticated user profile image
        authGroup.MapPut("/me/image", async (HttpRequest request, IMediator mediator) =>
        {
            if (!request.HasFormContentType || !request.Form.Files.Any())
            {
                return Results.BadRequest("No file provided");
            }

            var userId = request.HttpContext.User.GetUserId();
            var file = request.Form.Files[0];
            var data = await ImageUploads.ReadAsync(file);

            var result = await mediator.Send(new UploadUserImageCommand(userId, data, file.FileName));
            return result is not null ? Results.Ok(result) : Results.BadRequest();
        })
        .RequireAuthorization()
        .WithMetadata(new RequestSizeLimitAttribute(ImageUploads.RequestLimit))
        .DisableAntiforgery();

        return app;
    }

    private static IResult LockedResult(HttpContext httpContext, LoginLockedException locked)
    {
        httpContext.Response.Headers.RetryAfter = locked.RetryAfterSeconds.ToString(System.Globalization.CultureInfo.InvariantCulture);
        return Results.Json(new { code = "locked", retryAfterSeconds = locked.RetryAfterSeconds }, statusCode: StatusCodes.Status429TooManyRequests);
    }
}
