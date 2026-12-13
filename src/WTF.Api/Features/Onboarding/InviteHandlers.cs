using MediatR;
using Microsoft.EntityFrameworkCore;
using WTF.Api.Common.Tenancy;
using WTF.Api.Features.Audit.Enums;
using WTF.Api.Features.Auth.DTOs;
using WTF.Api.Features.Auth;
using WTF.Api.Features.Branding;
using WTF.Api.Features.Onboarding.DTOs;
using WTF.Api.Features.Platform;
using WTF.Api.Services;
using WTF.Calculations.Security;
using WTF.Domain.Data;
using WTF.Domain.Entities;

namespace WTF.Api.Features.Onboarding;

public record GetInvitePageQuery(string Token) : IRequest<InvitePageDto?>;

public record AcceptInviteCommand(string Token, string Password) : IRequest<LoginDto?>;

public record CreateInviteCommand(Guid TenantId) : IRequest<InviteCreatedDto>;

public record RevokeInviteCommand(Guid TenantId) : IRequest;

// Finds a live invite from the token in the link. Every reason for "no" (wrong, used, revoked, expired, shop suspended)
// answers the same, so the link cannot be used to learn anything. This is the one place that reads invites without a shop.
internal static class InviteLookup
{
    public static async Task<(OwnerInvite Invite, User Owner, Tenant Tenant)?> FindLiveAsync(WTFDbContext db, string? token, DateTime now, CancellationToken cancellationToken)
    {
        if (string.IsNullOrWhiteSpace(token) || token.Length > 100)
        {
            return null;
        }

        var hash = OwnerInviteService.Hash(token);
        var invite = await db.OwnerInvites.IgnoreQueryFilters().AsNoTracking()
            .FirstOrDefaultAsync(i => i.TokenHash == hash && i.UsedAt == null && i.RevokedAt == null && i.ExpiresAt > now, cancellationToken);
        if (invite is null)
        {
            return null;
        }

        var tenant = await db.Tenants.IgnoreQueryFilters().AsNoTracking().FirstOrDefaultAsync(t => t.Id == invite.TenantId, cancellationToken);
        var owner = await db.Users.IgnoreQueryFilters().AsNoTracking()
            .FirstOrDefaultAsync(u => u.Id == invite.UserId && u.TenantId == invite.TenantId && u.IsActive, cancellationToken);
        return tenant is null || owner is null || !TenantAccess.CanUse(tenant.Status) ? null : (invite, owner, tenant);
    }
}

public class GetInvitePageHandler(WTFDbContext db, IConfiguration config, IHttpContextAccessor http) : IRequestHandler<GetInvitePageQuery, InvitePageDto?>
{
    public async Task<InvitePageDto?> Handle(GetInvitePageQuery request, CancellationToken cancellationToken)
    {
        if (await InviteLookup.FindLiveAsync(db, request.Token, DateTime.UtcNow, cancellationToken) is not { } found)
        {
            return null;
        }

        var brand = BrandDefaults.WithAbsoluteLogo(await BrandDefaults.LoadAsync(db, found.Tenant.Id, cancellationToken), http);
        var support = config["Onboarding:SupportContact"];
        return new InvitePageDto(
            found.Tenant.Name,
            found.Owner.FirstName,
            found.Owner.Username,
            found.Invite.ExpiresAt,
            brand.LogoUrl,
            brand.PrimaryColor,
            string.IsNullOrWhiteSpace(support) ? null : support.Trim());
    }
}

public class AcceptInviteHandler(WTFDbContext db, ISender sender, ILoginThrottle throttle, IPlatformAuditService platformAudit, IAuditService audit) : IRequestHandler<AcceptInviteCommand, LoginDto?>
{
    public async Task<LoginDto?> Handle(AcceptInviteCommand request, CancellationToken cancellationToken)
    {
        var now = DateTime.UtcNow;
        if (await InviteLookup.FindLiveAsync(db, request.Token, now, cancellationToken) is not { } found)
        {
            return null;
        }

        await throttle.EnsureNotLockedAsync(LoginLockoutRules.KeyFor(found.Owner.Username), cancellationToken);

        var check = PasswordRules.Check(request.Password, found.Owner.Username, found.Tenant.Name);
        if (!check.IsOk)
        {
            throw new InvalidOperationException(MessageFor(check.Problems[0]));
        }

        db.UseTenant(found.Tenant.Id);
        await using var transaction = await db.Database.BeginTransactionAsync(cancellationToken);

        // The invite is burned first and only one of two simultaneous clicks can change the row.
        var burned = await db.OwnerInvites.IgnoreQueryFilters()
            .Where(i => i.Id == found.Invite.Id && i.UsedAt == null && i.RevokedAt == null && i.ExpiresAt > now)
            .ExecuteUpdateAsync(s => s.SetProperty(i => i.UsedAt, now), cancellationToken);
        if (burned != 1)
        {
            return null;
        }

        var user = await db.Users.IgnoreQueryFilters().FirstAsync(u => u.Id == found.Owner.Id && u.TenantId == found.Tenant.Id, cancellationToken);
        user.PasswordHash = BCrypt.Net.BCrypt.HashPassword(request.Password);
        user.MustChangePassword = false;
        user.UpdatedAt = now;
        await db.SaveChangesAsync(cancellationToken);
        await transaction.CommitAsync(cancellationToken);

        await audit.LogAsync(
            action: AuditAction.UserPasswordChanged,
            entityType: AuditEntityType.User,
            entityId: user.Id.ToString(),
            newValues: new { user.Username, Via = "invite link" },
            userId: user.Id,
            cancellationToken: cancellationToken);
        await platformAudit.LogAsync(PlatformActions.InviteAccepted, found.Tenant.Id, $"Owner '{user.Username}' opened the invite and chose a password.", cancellationToken: cancellationToken);

        return await sender.Send(new LoginCommand(user.Username, request.Password), cancellationToken);
    }

    private static string MessageFor(string problem) => problem switch
    {
        PasswordRules.TooShort => $"Use at least {PasswordRules.OwnerMinLength} characters.",
        PasswordRules.TooLong => $"Use at most {PasswordRules.MaxLength} characters.",
        PasswordRules.SameAsUsername => "The password cannot be your username.",
        PasswordRules.ContainsShopName => "The password cannot contain the shop name.",
        _ => "That password is too easy to guess. Try a longer phrase."
    };
}

public class CreateInviteHandler(WTFDbContext db, IConfiguration config, IPlatformAuditService audit) : IRequestHandler<CreateInviteCommand, InviteCreatedDto>
{
    public async Task<InviteCreatedDto> Handle(CreateInviteCommand request, CancellationToken cancellationToken)
    {
        var tenant = await db.Tenants.AsNoTracking().FirstOrDefaultAsync(t => t.Id == request.TenantId, cancellationToken)
            ?? throw new KeyNotFoundException("Shop not found.");
        if (!TenantAccess.CanUse(tenant.Status))
        {
            throw new InvalidOperationException("Resume the shop before sending an invite.");
        }

        db.UseTenant(tenant.Id);
        var owner = await db.Users.IgnoreQueryFilters().AsNoTracking()
            .Where(u => u.TenantId == tenant.Id && u.IsActive && u.RoleId == (int)Users.Enums.UserRoleEnum.Owner)
            .OrderBy(u => u.CreatedAt)
            .FirstOrDefaultAsync(cancellationToken)
            ?? throw new InvalidOperationException("This shop has no active owner.");

        var (token, expiresAt) = await OwnerInviteService.CreateAsync(db, tenant.Id, owner.Id, OwnerInviteService.Lifetime(config), DateTime.UtcNow, cancellationToken);
        await audit.LogAsync(PlatformActions.InviteCreated, tenant.Id, $"Invite link created for '{owner.Username}'.", cancellationToken: cancellationToken);
        return new InviteCreatedDto(token, expiresAt, owner.Username);
    }
}

public class RevokeInviteHandler(WTFDbContext db, IPlatformAuditService audit) : IRequestHandler<RevokeInviteCommand>
{
    public async Task Handle(RevokeInviteCommand request, CancellationToken cancellationToken)
    {
        if (!await db.Tenants.AnyAsync(t => t.Id == request.TenantId, cancellationToken))
        {
            throw new KeyNotFoundException("Shop not found.");
        }

        var revoked = await OwnerInviteService.RevokeOpenAsync(db, request.TenantId, null, DateTime.UtcNow, cancellationToken);
        await audit.LogAsync(PlatformActions.InviteRevoked, request.TenantId, $"Revoked {revoked} open invite link(s).", cancellationToken: cancellationToken);
    }
}
