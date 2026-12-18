using MediatR;
using Microsoft.EntityFrameworkCore;
using WTF.Api.Common.Tenancy;
using WTF.Api.Features.Auth.DTOs;
using WTF.Api.Services;
using WTF.Domain.Data;
using WTF.Domain.Entities;

namespace WTF.Api.Features.Auth;

public record RefreshTokenCommand(string RefreshToken) : IRequest<LoginDto?>;

public class RefreshTokenHandler(WTFDbContext db, IJwtService jwtService, IUserRoleService userRoleService, IConfiguration configuration) : IRequestHandler<RefreshTokenCommand, LoginDto?>
{
    public async Task<LoginDto?> Handle(RefreshTokenCommand request, CancellationToken cancellationToken)
    {
        var refreshToken = await db.RefreshTokens
            .IgnoreQueryFilters()
            .Include(rt => rt.User)
                .ThenInclude(u => u.UserImage)
                    .ThenInclude(ui => ui!.Image)
            .FirstOrDefaultAsync(rt => rt.Token == request.RefreshToken, cancellationToken);

        if (refreshToken is null || refreshToken.IsRevoked || refreshToken.ExpiresAt < DateTime.UtcNow || !refreshToken.User.IsActive || refreshToken.User.PlatformLockedAt != null)
        {
            return null;
        }

        if (!await TenantAccess.IsActiveAsync(db, refreshToken.TenantId, cancellationToken))
        {
            return null;
        }

        db.UseTenant(refreshToken.TenantId);

        refreshToken.IsRevoked = true;

        var role = await userRoleService.GetRoleNameAsync(refreshToken.User.Id, cancellationToken);
        var accessToken = jwtService.GenerateAccessToken(refreshToken.User, role);
        var newRefreshToken = jwtService.GenerateRefreshToken();

        var refreshTokenExpiration = DateTime.UtcNow.AddDays(int.Parse(configuration["Jwt:RefreshTokenExpirationDays"] ?? "7"));

        var newRefreshTokenEntity = new RefreshToken
        {
            UserId = refreshToken.UserId,
            Token = newRefreshToken,
            ExpiresAt = refreshTokenExpiration,
            CreatedAt = DateTime.UtcNow,
            IsRevoked = false
        };

        db.RefreshTokens.Add(newRefreshTokenEntity);
        await db.SaveChangesAsync(cancellationToken);

        return new LoginDto(
            accessToken,
            newRefreshToken,
            DateTime.UtcNow.AddMinutes(int.Parse(configuration["Jwt:AccessTokenExpirationMinutes"] ?? "60")),
            refreshToken.User.MustChangePassword
        );
    }
}
