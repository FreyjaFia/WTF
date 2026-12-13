using MediatR;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;
using System.Text.RegularExpressions;
using WTF.Api.Common.Catalog;
using WTF.Api.Common.Tenancy;
using WTF.Api.Features.Onboarding;
using WTF.Api.Features.OrderLinks;
using WTF.Api.Features.Subscriptions;
using WTF.Api.Features.Users.Enums;
using WTF.Api.Services;
using WTF.Domain.Data;
using WTF.Domain.Entities;

namespace WTF.Api.Features.Platform;

public record CreateTenantCommand(
    string Name,
    string Slug,
    string OwnerFirstName,
    string OwnerLastName,
    string OwnerUsername,
    bool IsTrial = false,
    string? PlanCode = null,
    bool SendInvite = false) : IRequest<CreatedTenantDto>;

public partial class CreateTenantHandler(WTFDbContext db, IPlatformAuditService audit, IOptions<SubscriptionOptions> subscriptionOptions, IConfiguration config) : IRequestHandler<CreateTenantCommand, CreatedTenantDto>
{
    public static readonly string[] ReservedSlugs =
        ["www", "api", "app", "admin", "platform", "shop", "static", "mail", "support", "login", "wtf", "test", "demo", "staging"];

    public async Task<CreatedTenantDto> Handle(CreateTenantCommand request, CancellationToken cancellationToken)
    {
        var name = request.Name?.Trim() ?? string.Empty;
        var slug = request.Slug?.Trim().ToLowerInvariant() ?? string.Empty;
        var username = request.OwnerUsername?.Trim() ?? string.Empty;
        var firstName = request.OwnerFirstName?.Trim() ?? string.Empty;
        var lastName = request.OwnerLastName?.Trim() ?? string.Empty;

        Validate(name, slug, username, firstName, lastName);

        if (await db.Tenants.AnyAsync(t => t.Slug == slug, cancellationToken)
            || await db.TenantTombstones.AnyAsync(t => t.Slug == slug, cancellationToken))
        {
            throw new InvalidOperationException("That shop address is already taken.");
        }

        var systemUsername = SystemUsernameFor(slug);
        var normalized = new[] { username.ToLowerInvariant(), systemUsername };
        if (await db.Users.IgnoreQueryFilters().AnyAsync(u => normalized.Contains(u.Username.ToLower()), cancellationToken))
        {
            throw new InvalidOperationException("Username already exists.");
        }

        var planCode = request.PlanCode?.Trim() ?? string.Empty;
        if (planCode.Length == 0)
        {
            throw new InvalidOperationException("Choose a plan for the shop.");
        }

        var plan = await db.Plans.FirstOrDefaultAsync(p => p.Code == planCode && p.IsActive, cancellationToken)
            ?? throw new InvalidOperationException("Plan not found.");

        var password = TemporaryPassword.Generate();
        var now = DateTime.UtcNow;
        var tenant = new Tenant
        {
            Id = Guid.NewGuid(),
            Name = name,
            Slug = slug,
            Status = request.IsTrial ? TenantAccess.Trial : TenantAccess.Active,
            CreatedAt = now
        };

        var ownerId = Guid.NewGuid();
        var systemId = Guid.NewGuid();

        await using var transaction = await db.Database.BeginTransactionAsync(cancellationToken);

        // Catalog ids are picked after the highest id in use, so shops made at the same moment take turns until their transaction ends.
        await db.Database.ExecuteSqlRawAsync(
            "EXEC sp_getapplock @Resource = 'wtf-tenant-catalog-copy', @LockMode = 'Exclusive', @LockOwner = 'Transaction', @LockTimeout = 60000",
            cancellationToken);

        db.Tenants.Add(tenant);
        await db.SaveChangesAsync(cancellationToken);

        // A trial runs for the trial days; a paid shop gets its first month and is then invoiced from the platform page.
        var settings = subscriptionOptions.Value;
        var periodEnd = request.IsTrial ? now.AddDays(settings.TrialDays) : now.AddMonths(1);
        db.TenantSubscriptions.Add(new TenantSubscription
        {
            TenantId = tenant.Id,
            PlanId = plan.Id,
            CurrentPeriodStart = now,
            CurrentPeriodEnd = periodEnd,
            GraceDays = settings.DefaultGraceDays,
            UpdatedAt = now
        });
        await db.SaveChangesAsync(cancellationToken);

        db.UseTenant(tenant.Id);
        CatalogChangeRecorder.RecordBaseline(db, tenant.Id);
        await Branding.BrandDefaults.SaveAsync(db, tenant.Id, Branding.BrandDefaults.For(name), cancellationToken);

        // Every shop has a Main branch from the start, so code never has to ask whether a shop has branches.
        var mainBranch = new Branch
        {
            Id = Guid.NewGuid(),
            TenantId = tenant.Id,
            Name = "Main",
            Code = Branches.BranchCodes.FromShopName(name),
            TimeZone = "Asia/Manila",
            IsActive = true,
            IsMain = true,
            CreatedAt = now
        };
        db.Branches.Add(mainBranch);
        await db.SaveChangesAsync(cancellationToken);

        // Users.CreatedBy is a required self-reference, so each first user is created by itself.
        db.Users.Add(new User
        {
            Id = ownerId,
            Username = username,
            PasswordHash = BCrypt.Net.BCrypt.HashPassword(password),
            FirstName = firstName,
            LastName = lastName,
            IsActive = true,
            RoleId = (int)UserRoleEnum.Owner,
            CreatedAt = now,
            CreatedBy = ownerId,
            MustChangePassword = true,
            DefaultBranchId = mainBranch.Id,
            BranchScope = (byte)Branches.Enums.BranchScopeEnum.All
        });

        db.Users.Add(new User
        {
            Id = systemId,
            Username = systemUsername,
            PasswordHash = BCrypt.Net.BCrypt.HashPassword(TemporaryPassword.Generate()),
            FirstName = "Customer",
            LastName = "Link",
            IsActive = false,
            RoleId = (int)UserRoleEnum.Cashier,
            CreatedAt = now,
            CreatedBy = ownerId,
            DefaultBranchId = mainBranch.Id,
            BranchScope = (byte)Branches.Enums.BranchScopeEnum.Selected
        });

        db.UserBranches.AddRange(
            new UserBranch { UserId = ownerId, BranchId = mainBranch.Id, CreatedAt = now },
            new UserBranch { UserId = systemId, BranchId = mainBranch.Id, CreatedAt = now });

        // Only a shop made with an invite link goes through the first-run steps; one made with a temporary password keeps the old, plain start.
        if (request.SendInvite)
        {
            db.TenantOnboardings.Add(new TenantOnboarding { TenantId = tenant.Id, StartedAt = now });
        }

        await db.SaveChangesAsync(cancellationToken);
        await TenantCatalogTemplate.CopyAsync(db, tenant.Id, ownerId, cancellationToken);

        string? inviteToken = null;
        DateTime? inviteExpiresAt = null;
        if (request.SendInvite)
        {
            (inviteToken, var expires) = await OwnerInviteService.CreateAsync(db, tenant.Id, ownerId, OwnerInviteService.Lifetime(config), now, cancellationToken);
            inviteExpiresAt = expires;
        }

        await transaction.CommitAsync(cancellationToken);

        await audit.LogAsync(PlatformActions.TenantCreated, tenant.Id, $"Created '{name}' ({slug}) on the {plan.Name} plan; first user '{username}'.", cancellationToken: cancellationToken);

        var dto = new PlatformTenantDto(tenant.Id, name, slug, tenant.Status, PlatformTenantNames.StatusName(tenant.Status), now, 2, 0, null);
        return new CreatedTenantDto(dto, username, request.SendInvite ? string.Empty : password, inviteToken, inviteExpiresAt);
    }

    // The username column holds 50 characters, so a long address is cut and ends with a short hash of the whole address to stay unique.
    public static string SystemUsernameFor(string slug)
    {
        const int maxLength = 50;
        var name = SubmitPublicOrderHandler.SystemUsernamePrefix + slug;
        if (name.Length <= maxLength)
        {
            return name;
        }

        var hash = Convert.ToHexString(System.Security.Cryptography.SHA256.HashData(System.Text.Encoding.UTF8.GetBytes(slug)))[..8].ToLowerInvariant();
        var keep = maxLength - SubmitPublicOrderHandler.SystemUsernamePrefix.Length - hash.Length - 1;
        return $"{SubmitPublicOrderHandler.SystemUsernamePrefix}{slug[..keep]}-{hash}";
    }

    private static void Validate(string name, string slug, string username, string firstName, string lastName)
    {
        if (name.Length is 0 or > 100)
        {
            throw new InvalidOperationException("Shop name is required (100 characters at most).");
        }

        if (!SlugPattern().IsMatch(slug))
        {
            throw new InvalidOperationException("Shop address must be 3 to 50 lowercase letters, numbers or dashes, and cannot start or end with a dash.");
        }

        if (ReservedSlugs.Contains(slug))
        {
            throw new InvalidOperationException("That shop address is reserved.");
        }

        if (username.Length is 0 or > 50 || firstName.Length is 0 or > 50 || lastName.Length is 0 or > 50)
        {
            throw new InvalidOperationException("Owner username, first name and last name are required (50 characters at most).");
        }
    }

    [GeneratedRegex("^[a-z0-9][a-z0-9-]{1,48}[a-z0-9]$")]
    private static partial Regex SlugPattern();
}
