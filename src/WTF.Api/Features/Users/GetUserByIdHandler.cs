using MediatR;
using Microsoft.EntityFrameworkCore;
using WTF.Api.Common.Extensions;
using WTF.Api.Features.Auth;
using WTF.Api.Features.Users.DTOs;
using WTF.Calculations.Security;
using WTF.Domain.Data;

namespace WTF.Api.Features.Users;

public record GetUserByIdQuery(Guid Id) : IRequest<UserDto?>;

public class GetUserByIdHandler(WTFDbContext db, IHttpContextAccessor httpContextAccessor, ILoginThrottle throttle) : IRequestHandler<GetUserByIdQuery, UserDto?>
{
    public async Task<UserDto?> Handle(GetUserByIdQuery request, CancellationToken cancellationToken)
    {
        var user = await UserBranchVisibility.VisibleTo(db, httpContextAccessor.HttpContext!.User.GetUserId())
            .Include(u => u.Role)
            .Include(u => u.UserImage)
                .ThenInclude(ui => ui!.Image)
            .FirstOrDefaultAsync(u => u.Id == request.Id, cancellationToken);

        if (user == null)
        {
            return null;
        }

        var imageUrl = user.UserImage != null && user.UserImage.Image != null
            ? user.UserImage.Image.ImageUrl
            : null;

        imageUrl = UrlExtensions.ToAbsoluteUrl(httpContextAccessor, imageUrl);

        var lockedUntil = await throttle.LockedUntilAsync(LoginLockoutRules.KeyFor(user.Username), cancellationToken);

        return UserMapping.ToDto(user, imageUrl, lockedUntil: lockedUntil);
    }
}
