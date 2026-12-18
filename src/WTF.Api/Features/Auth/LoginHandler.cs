using MediatR;
using Microsoft.EntityFrameworkCore;
using WTF.Api.Common.Tenancy;
using WTF.Api.Features.Audit.Enums;
using WTF.Api.Features.Auth.DTOs;
using WTF.Api.Services;
using WTF.Calculations.Security;
using WTF.Domain.Data;
using WTF.Domain.Entities;

namespace WTF.Api.Features.Auth;

public record LoginCommand(string Username, string Password) : IRequest<LoginDto>;

public class LoginHandler(
    WTFDbContext db,
    IJwtService jwtService,
    IUserRoleService userRoleService,
    IConfiguration config,
    IAuditService auditService,
    ILoginThrottle throttle) : IRequestHandler<LoginCommand, LoginDto>
{
    public const string PlatformLockedMessage = "This account is locked by support. Please contact support to unlock it.";

    private static readonly string DummyHash = BCrypt.Net.BCrypt.HashPassword("not-a-real-password");

    public async Task<LoginDto> Handle(LoginCommand request, CancellationToken cancellationToken)
    {
        var usernameKey = LoginLockoutRules.KeyFor(request.Username);

        // Even the right password is refused while the name is locked, so a lock cannot be used to find the password.
        await throttle.EnsureNotLockedAsync(usernameKey, cancellationToken);

        var user = await db.Users
            .IgnoreQueryFilters()
            .Include(u => u.UserImage)
                .ThenInclude(ui => ui!.Image)
            .FirstOrDefaultAsync(u => u.Username == request.Username && u.IsActive, cancellationToken);

        if (user == null)
        {
            // Spend the same time as a real check so the answer does not show whether the name exists.
            BCrypt.Net.BCrypt.Verify(request.Password ?? string.Empty, DummyHash);
            await throttle.RecordFailureAsync(usernameKey, null, cancellationToken);
            return null!;
        }

        if (!BCrypt.Net.BCrypt.Verify(request.Password, user.PasswordHash))
        {
            db.UseTenant(user.TenantId);
            await throttle.RecordFailureAsync(usernameKey, user, cancellationToken);
            return null!;
        }

        if (user.PlatformLockedAt is not null)
        {
            throw new InvalidOperationException(PlatformLockedMessage);
        }

        await TenantAccess.EnsureActiveAsync(db, user.TenantId, cancellationToken);
        await UserSeatLookup.EnsureNotBlockedAsync(db, user.TenantId, user.Id, cancellationToken);

        db.UseTenant(user.TenantId);
        await throttle.RecordSuccessAsync(usernameKey, user, cancellationToken);

        var role = await userRoleService.GetRoleNameAsync(user.Id, cancellationToken);
        var accessToken = jwtService.GenerateAccessToken(user, role);
        var refreshToken = jwtService.GenerateRefreshToken();

        var refreshTokenExpiration = DateTime.UtcNow.AddDays(int.Parse(config["Jwt:RefreshTokenExpirationDays"] ?? "7"));

        var refreshTokenEntity = new RefreshToken
        {
            UserId = user.Id,
            Token = refreshToken,
            ExpiresAt = refreshTokenExpiration,
            CreatedAt = DateTime.UtcNow,
            IsRevoked = false
        };

        db.RefreshTokens.Add(refreshTokenEntity);
        await db.SaveChangesAsync(cancellationToken);

        await auditService.LogAsync(
            action: AuditAction.UserLogin,
            entityType: AuditEntityType.User,
            entityId: user.Id.ToString(),
            newValues: new
            {
                user.Username,
                user.FirstName,
                user.LastName
            },
            userId: user.Id,
            cancellationToken: cancellationToken);

        return new LoginDto(
            accessToken,
            refreshToken,
            DateTime.UtcNow.AddMinutes(int.Parse(config["Jwt:AccessTokenExpirationMinutes"] ?? "60")),
            user.MustChangePassword
        );
    }
}
