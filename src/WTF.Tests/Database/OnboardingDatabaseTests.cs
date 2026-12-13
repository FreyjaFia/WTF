using MediatR;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using NSubstitute;
using WTF.Api.Features.Auth.DTOs;
using WTF.Api.Features.Auth;
using WTF.Api.Features.Onboarding.DTOs;
using WTF.Api.Features.Onboarding;
using WTF.Api.Features.Platform;
using WTF.Api.Services;
using WTF.Domain.Data;
using WTF.Domain.Entities;
using WTF.Tests.Infrastructure;

namespace WTF.Tests.Database;

public class OnboardingDatabaseTests
{
    private const string GoodPassword = "bagong-umaga-2027";

    private static readonly IConfiguration Config = new ConfigurationBuilder().Build();

    private static WTFDbContext PlatformContext(SqlTestDatabase database) => database.CreateContext(new SwitchableTenant());

    private static async Task<CreatedTenantDto> CreateShopAsync(SqlTestDatabase database, string slug, bool invite = true)
    {
        await using var db = PlatformContext(database);
        if (!await db.Plans.AnyAsync(p => p.Code == "starter"))
        {
            db.Plans.Add(new Plan { Code = "starter", Name = "Starter", MonthlyPrice = 1500, Features = "pos,orders", IsActive = true, SortOrder = 1 });
            await db.SaveChangesAsync();
        }

        return await new CreateTenantHandler(db, new PlatformAuditService(db, TestRequest.None()), Microsoft.Extensions.Options.Options.Create(new WTF.Api.Features.Subscriptions.SubscriptionOptions()), Config)
            .Handle(new CreateTenantCommand("Kape Kalye " + slug, slug, "Ana", "Reyes", slug + ".owner", false, "starter", invite), CancellationToken.None);
    }

    private static AcceptInviteHandler Accept(WTFDbContext db, ISender sender) =>
        new(db, sender, Substitute.For<ILoginThrottle>(), new PlatformAuditService(db, TestRequest.None()), Substitute.For<IAuditService>());

    private static ISender LoginSender()
    {
        var sender = Substitute.For<ISender>();
        sender.Send(Arg.Any<LoginCommand>(), Arg.Any<CancellationToken>()).Returns(new LoginDto("access", "refresh", DateTime.UtcNow.AddHours(1), false));
        return sender;
    }

    private static OnboardingHandlers Shop(SqlTestDatabase database, Guid tenantId, Guid userId, out WTFDbContext db)
    {
        db = database.CreateContext(new FixedTenant(tenantId));
        return new OnboardingHandlers(db, new FixedTenant(tenantId), TestRequest.As(userId), Config);
    }

    [SqlFact]
    public async Task CreateTenant_WithInvite_ReturnsALinkAndNoPassword_AndAnOnboardingRow()
    {
        await using var database = await SqlTestDatabase.CreateAsync();

        var created = await CreateShopAsync(database, "mayon");

        created.TemporaryPassword.ShouldBe(string.Empty);
        created.InviteToken.ShouldNotBeNullOrEmpty();
        await using var db = database.CreateContext();
        var stored = await db.OwnerInvites.SingleAsync();
        stored.TokenHash.ShouldBe(OwnerInviteService.Hash(created.InviteToken!));
        stored.TokenHash.ShouldNotContain(created.InviteToken!);
        (await db.TenantOnboardings.SingleAsync(o => o.TenantId == created.Tenant.Id)).WizardCompletedAt.ShouldBeNull();
    }

    [SqlFact]
    public async Task CreateTenant_WithoutInvite_KeepsTheTemporaryPassword()
    {
        await using var database = await SqlTestDatabase.CreateAsync();

        var created = await CreateShopAsync(database, "taal", invite: false);

        created.TemporaryPassword.Length.ShouldBeGreaterThan(0);
        created.InviteToken.ShouldBeNull();
    }

    [SqlFact]
    public async Task InvitePage_ShowsTheShopAndOwner_AndEveryDeadLinkAnswersTheSame()
    {
        await using var database = await SqlTestDatabase.CreateAsync();
        var created = await CreateShopAsync(database, "bohol");

        await using var db = PlatformContext(database);
        var handler = new GetInvitePageHandler(db, Config, TestRequest.None());

        var page = await handler.Handle(new GetInvitePageQuery(created.InviteToken!), CancellationToken.None);
        page.ShouldNotBeNull();
        page.ShopName.ShouldBe("Kape Kalye bohol");
        page.OwnerFirstName.ShouldBe("Ana");
        page.Username.ShouldBe("bohol.owner");

        (await handler.Handle(new GetInvitePageQuery("not-a-token"), CancellationToken.None)).ShouldBeNull();
        (await handler.Handle(new GetInvitePageQuery(string.Empty), CancellationToken.None)).ShouldBeNull();

        await using (var revoke = PlatformContext(database))
        {
            await new RevokeInviteHandler(revoke, new PlatformAuditService(revoke, TestRequest.None()))
                .Handle(new RevokeInviteCommand(created.Tenant.Id), CancellationToken.None);
        }

        await using var again = PlatformContext(database);
        (await new GetInvitePageHandler(again, Config, TestRequest.None()).Handle(new GetInvitePageQuery(created.InviteToken!), CancellationToken.None)).ShouldBeNull();
    }

    [SqlFact]
    public async Task AcceptInvite_RefusesAWeakPassword_ThenSetsTheChosenOne_AndBurnsTheLink()
    {
        await using var database = await SqlTestDatabase.CreateAsync();
        var created = await CreateShopAsync(database, "siargao");

        await using (var weak = PlatformContext(database))
        {
            var error = await Should.ThrowAsync<InvalidOperationException>(() =>
                Accept(weak, LoginSender()).Handle(new AcceptInviteCommand(created.InviteToken!, "short"), CancellationToken.None));
            error.Message.ShouldContain("12");
        }

        await using (var ok = PlatformContext(database))
        {
            var login = await Accept(ok, LoginSender()).Handle(new AcceptInviteCommand(created.InviteToken!, GoodPassword), CancellationToken.None);
            login.ShouldNotBeNull();
        }

        await using var check = database.CreateContext();
        var owner = await check.Users.SingleAsync(u => u.Username == "siargao.owner");
        BCrypt.Net.BCrypt.Verify(GoodPassword, owner.PasswordHash).ShouldBeTrue();
        owner.MustChangePassword.ShouldBeFalse();
        (await check.OwnerInvites.SingleAsync()).UsedAt.ShouldNotBeNull();

        await using var second = PlatformContext(database);
        (await Accept(second, LoginSender()).Handle(new AcceptInviteCommand(created.InviteToken!, GoodPassword), CancellationToken.None)).ShouldBeNull();
    }

    [SqlFact]
    public async Task AcceptInvite_TwoAtOnce_OnlyOneWins()
    {
        await using var database = await SqlTestDatabase.CreateAsync();
        var created = await CreateShopAsync(database, "palawan");

        var attempts = Enumerable.Range(0, 4).Select(async _ =>
        {
            await using var db = PlatformContext(database);
            return await Accept(db, LoginSender()).Handle(new AcceptInviteCommand(created.InviteToken!, GoodPassword), CancellationToken.None);
        });

        var results = await Task.WhenAll(attempts);

        results.Count(r => r is not null).ShouldBe(1);
    }

    [SqlFact]
    public async Task ResendingAnInvite_KillsTheOldLink()
    {
        await using var database = await SqlTestDatabase.CreateAsync();
        var created = await CreateShopAsync(database, "cebu");

        InviteCreatedDto fresh;
        await using (var db = PlatformContext(database))
        {
            fresh = await new CreateInviteHandler(db, Config, new PlatformAuditService(db, TestRequest.None()))
                .Handle(new CreateInviteCommand(created.Tenant.Id), CancellationToken.None);
        }

        await using var read = PlatformContext(database);
        var page = new GetInvitePageHandler(read, Config, TestRequest.None());
        (await page.Handle(new GetInvitePageQuery(created.InviteToken!), CancellationToken.None)).ShouldBeNull();
        (await page.Handle(new GetInvitePageQuery(fresh.Token), CancellationToken.None)).ShouldNotBeNull();
        (await read.OwnerInvites.IgnoreQueryFilters().CountAsync(i => i.RevokedAt == null && i.UsedAt == null)).ShouldBe(1);
    }

    [SqlFact]
    public async Task AnInviteOfShopA_NeverChangesAUserOfShopB()
    {
        await using var database = await SqlTestDatabase.CreateAsync();
        var a = await CreateShopAsync(database, "shopa");
        var b = await CreateShopAsync(database, "shopb");

        await using (var db = PlatformContext(database))
        {
            (await Accept(db, LoginSender()).Handle(new AcceptInviteCommand(a.InviteToken!, GoodPassword), CancellationToken.None)).ShouldNotBeNull();
        }

        await using var check = database.CreateContext();
        var ownerB = await check.Users.SingleAsync(u => u.Username == "shopb.owner");
        ownerB.MustChangePassword.ShouldBeTrue();
        BCrypt.Net.BCrypt.Verify(GoodPassword, ownerB.PasswordHash).ShouldBeFalse();
        (await check.OwnerInvites.SingleAsync(i => i.TenantId == b.Tenant.Id)).UsedAt.ShouldBeNull();
    }

    [SqlFact]
    public async Task StarterMenu_AddsHiddenProductsOnce_ThenPublishActivatesThem()
    {
        await using var database = await SqlTestDatabase.CreateAsync();
        var created = await CreateShopAsync(database, "iloilo");
        var other = await CreateShopAsync(database, "davao");
        var ownerId = await OwnerIdAsync(database, created.Tenant.Id);

        var handlers = Shop(database, created.Tenant.Id, ownerId, out var db);
        await using (db)
        {
            var first = await handlers.Handle(new ApplyStarterMenuCommand("coffee"), CancellationToken.None);
            first.HiddenProductCount.ShouldBe(TenantStarterMenu.Products.Count);
            first.StarterMenu.ShouldBe("coffee");
            first.Steps.Single(s => s.Key == "menu").State.ShouldBe("todo");
        }

        var again = Shop(database, created.Tenant.Id, ownerId, out var db2);
        await using (db2)
        {
            var second = await again.Handle(new ApplyStarterMenuCommand("coffee"), CancellationToken.None);
            second.HiddenProductCount.ShouldBe(TenantStarterMenu.Products.Count);
            (await db2.Products.CountAsync(p => p.TemplateKey != null)).ShouldBe(TenantStarterMenu.Products.Count);
        }

        var publish = Shop(database, created.Tenant.Id, ownerId, out var db3);
        await using (db3)
        {
            var published = await publish.Handle(new PublishMenuCommand(), CancellationToken.None);
            published.HiddenProductCount.ShouldBe(0);
            published.Steps.Single(s => s.Key == "menu").State.ShouldBe("done");
            (await db3.Products.CountAsync(p => p.IsActive && p.TemplateKey != null)).ShouldBe(TenantStarterMenu.Products.Count);
        }

        await using var check = database.CreateContext();
        (await check.Products.IgnoreQueryFilters().CountAsync(p => p.TenantId == other.Tenant.Id && p.TemplateKey != null)).ShouldBe(0);
    }

    [SqlFact]
    public async Task SkipAndDismiss_AreRemembered_AndTheFirstOrderCannotBeSkipped()
    {
        await using var database = await SqlTestDatabase.CreateAsync();
        var created = await CreateShopAsync(database, "bicol");
        var ownerId = await OwnerIdAsync(database, created.Tenant.Id);

        var skip = Shop(database, created.Tenant.Id, ownerId, out var db);
        await using (db)
        {
            var result = await skip.Handle(new SkipOnboardingStepCommand("staff"), CancellationToken.None);
            result.Steps.Single(s => s.Key == "staff").State.ShouldBe("skipped");
            await Should.ThrowAsync<InvalidOperationException>(() => skip.Handle(new SkipOnboardingStepCommand("first-order"), CancellationToken.None));
            (await skip.Handle(new DismissOnboardingCommand(true), CancellationToken.None)).Visible.ShouldBeFalse();
            (await skip.Handle(new DismissOnboardingCommand(false), CancellationToken.None)).Visible.ShouldBeTrue();
        }
    }

    [SqlFact]
    public async Task AShopWithNoOnboardingRow_IsNotShownTheChecklist()
    {
        await using var database = await SqlTestDatabase.CreateAsync();
        var created = await CreateShopAsync(database, "samar");
        var ownerId = await OwnerIdAsync(database, created.Tenant.Id);
        await using (var db = database.CreateContext())
        {
            db.TenantOnboardings.RemoveRange(db.TenantOnboardings.IgnoreQueryFilters().Where(o => o.TenantId == created.Tenant.Id));
            await db.SaveChangesAsync();
        }

        var handlers = Shop(database, created.Tenant.Id, ownerId, out var shop);
        await using (shop)
        {
            var result = await handlers.Handle(new GetOnboardingQuery(), CancellationToken.None);
            result.Visible.ShouldBeFalse();
            result.WizardCompleted.ShouldBeTrue();
        }
    }

    [SqlFact]
    public async Task PlatformList_ShowsProgressInviteStateAndStuckShops()
    {
        await using var database = await SqlTestDatabase.CreateAsync();
        var fresh = await CreateShopAsync(database, "fresh");
        var old = await CreateShopAsync(database, "oldie");
        await using (var db = database.CreateContext())
        {
            var tenant = await db.Tenants.SingleAsync(t => t.Id == old.Tenant.Id);
            tenant.CreatedAt = DateTime.UtcNow.AddDays(-9);
            await db.SaveChangesAsync();
        }

        await using var read = PlatformContext(database);
        var rows = await new GetPlatformOnboardingHandler(read).Handle(new GetPlatformOnboardingQuery(), CancellationToken.None);

        var freshRow = rows.Single(r => r.TenantId == fresh.Tenant.Id);
        freshRow.InviteState.ShouldBe("open");
        freshRow.Stuck.ShouldBeFalse();
        freshRow.OwnerUsername.ShouldBe("fresh.owner");
        var oldRow = rows.Single(r => r.TenantId == old.Tenant.Id);
        oldRow.InviteState.ShouldBe("open");
        oldRow.Stuck.ShouldBeTrue();
        oldRow.FirstOrder.ShouldBeFalse();
    }

    private static async Task<Guid> OwnerIdAsync(SqlTestDatabase database, Guid tenantId)
    {
        await using var db = database.CreateContext();
        return await db.Users.IgnoreQueryFilters().Where(u => u.TenantId == tenantId && u.RoleId == 4).Select(u => u.Id).SingleAsync();
    }
}
