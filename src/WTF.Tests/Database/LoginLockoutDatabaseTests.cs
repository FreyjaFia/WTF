using Microsoft.Extensions.Configuration;
using NSubstitute;
using WTF.Api.Features.Audit.Enums;
using WTF.Api.Features.Auth;
using WTF.Api.Features.Notifications;
using WTF.Api.Features.Users;
using WTF.Api.Services;
using WTF.Calculations.Security;
using WTF.Domain.Data;
using WTF.Tests.Infrastructure;

namespace WTF.Tests.Database;

public class LoginLockoutDatabaseTests
{
    private const string Password = "S3cret-pass";

    private sealed record World(SqlTestDatabase Database, Domain.Entities.User Owner, Domain.Entities.User Cashier, FixedClock Clock, IAuditService Audit, INotificationService Notifications);

    private static IConfiguration Config() => new ConfigurationBuilder().AddInMemoryCollection(new Dictionary<string, string?>
    {
        ["Jwt:SecretKey"] = "unit-test-secret-key-that-is-long-enough-for-hmac-sha256",
        ["Jwt:Issuer"] = "wtf-tests",
        ["Jwt:Audience"] = "wtf-clients",
    }).Build();

    private static async Task<World> SeedAsync()
    {
        var database = await SqlTestDatabase.CreateAsync();
        var owner = await SqlSeed.UserAsync(database, "owner", roleId: 4);
        var cashier = await SqlSeed.UserAsync(database, "ana.reyes", roleId: 2);
        await using var db = database.CreateContext();
        foreach (var user in db.Users.ToList())
        {
            user.PasswordHash = BCrypt.Net.BCrypt.HashPassword(Password);
        }

        await db.SaveChangesAsync();
        return new World(database, owner, cashier, new FixedClock(FixedClock.Today), Substitute.For<IAuditService>(), Substitute.For<INotificationService>());
    }

    private static LoginHandler Login(World w, WTFDbContext db)
    {
        var cfg = Config();
        return new LoginHandler(db, new JwtService(cfg, TestRequest.None()), new UserRoleService(db), cfg, w.Audit, Throttle(w, db));
    }

    private static ILoginThrottle Throttle(World w, WTFDbContext db) => TestFakes.Throttle(db, w.Clock, w.Audit, w.Notifications);

    private static async Task<LoginLockedException> LockAsync(World w, string typed = "ana.reyes")
    {
        for (var i = 0; i < LoginLockoutRules.MaxFailures - 1; i++)
        {
            await using var db = w.Database.CreateContext();
            (await Login(w, db).Handle(new LoginCommand(typed, "wrong"), CancellationToken.None)).ShouldBeNull();
        }

        await using var last = w.Database.CreateContext();
        return await Should.ThrowAsync<LoginLockedException>(() => Login(w, last).Handle(new LoginCommand(typed, "wrong"), CancellationToken.None));
    }

    [SqlFact]
    public async Task FourWrongPasswordsAreOnlyRefused_TheFifthLocks_AndTheRightPasswordIsRefusedDuringTheLock()
    {
        await using var w = await WithDisposeAsync(await SeedAsync());

        var locked = await LockAsync(w.World);

        locked.RetryAfterSeconds.ShouldBe(15 * 60);
        await using var db = w.World.Database.CreateContext();
        await Should.ThrowAsync<LoginLockedException>(() => Login(w.World, db).Handle(new LoginCommand("ana.reyes", Password), CancellationToken.None));
    }

    [SqlFact]
    public async Task ARightPasswordAfterTheLockEndsSignsInAndStartsAFreshCount()
    {
        await using var w = await WithDisposeAsync(await SeedAsync());
        await LockAsync(w.World);

        w.World.Clock.Utc = w.World.Clock.Utc.AddMinutes(15).AddSeconds(1);
        await using var db = w.World.Database.CreateContext();
        (await Login(w.World, db).Handle(new LoginCommand("ana.reyes", Password), CancellationToken.None)).ShouldNotBeNull();

        await using var after = w.World.Database.CreateContext();
        (await Throttle(w.World, after).LockedUntilAsync("ana.reyes", CancellationToken.None)).ShouldBeNull();
    }

    [SqlFact]
    public async Task ANameThatDoesNotExistLocksTheSameWay()
    {
        await using var w = await WithDisposeAsync(await SeedAsync());

        var locked = await LockAsync(w.World, "  NOBODY ");

        locked.RetryAfterSeconds.ShouldBe(15 * 60);
        await w.World.Notifications.DidNotReceiveWithAnyArgs().NotifyAsync(default!, default!, default);
        await w.World.Audit.DidNotReceiveWithAnyArgs().LogAsync(default, default, default!);
    }

    [SqlFact]
    public async Task TheLockIsAnnouncedOnce_ToPeopleWhoCanEditUsers_AndAuditedWithoutThePassword()
    {
        await using var w = await WithDisposeAsync(await SeedAsync());

        await LockAsync(w.World);

        await w.World.Notifications.Received(1).NotifyAsync(
            Arg.Is<IReadOnlyCollection<Guid>>(ids => ids.Count == 1 && ids.Contains(w.World.Owner.Id)),
            Arg.Is<NotificationMessage>(m => m.Kind == NotificationKinds.UserLocked
                && m.Title == SecurityAlertRules.LockedTitle
                && m.Body == SecurityAlertRules.LockedBody("Al Em")
                && m.SubjectId == w.World.Cashier.Id
                && m.Path == $"/management/users/edit/{w.World.Cashier.Id}"),
            Arg.Any<CancellationToken>());
        await w.World.Audit.Received(5).LogAsync(AuditAction.UserLoginFailed, AuditEntityType.User, w.World.Cashier.Id.ToString(),
            Arg.Any<object?>(), Arg.Is<object?>(o => o != null && !o.ToString()!.Contains("wrong")), w.World.Cashier.Id, Arg.Any<CancellationToken>());
        await w.World.Audit.Received(1).LogAsync(AuditAction.UserLocked, AuditEntityType.User, w.World.Cashier.Id.ToString(),
            Arg.Any<object?>(), Arg.Any<object?>(), w.World.Cashier.Id, Arg.Any<CancellationToken>());

        await using var db = w.World.Database.CreateContext();
        await Should.ThrowAsync<LoginLockedException>(() => Login(w.World, db).Handle(new LoginCommand("ana.reyes", "wrong"), CancellationToken.None));
        await w.World.Notifications.ReceivedWithAnyArgs(1).NotifyAsync(default!, default!, default);
    }

    [SqlFact]
    public async Task UnlockingLetsThePersonSignInAtOnce_AndIsAudited()
    {
        await using var w = await WithDisposeAsync(await SeedAsync());
        await LockAsync(w.World);

        await using (var db = w.World.Database.CreateContext())
        {
            var handler = new UnlockUserHandler(db, TestRequest.As(w.World.Owner.Id), w.World.Audit, Throttle(w.World, db));
            (await handler.Handle(new UnlockUserCommand(w.World.Cashier.Id), CancellationToken.None)).ShouldBeTrue();
            (await handler.Handle(new UnlockUserCommand(Guid.NewGuid()), CancellationToken.None)).ShouldBeFalse();
        }

        await using var again = w.World.Database.CreateContext();
        (await Login(w.World, again).Handle(new LoginCommand("ana.reyes", Password), CancellationToken.None)).ShouldNotBeNull();
        await w.World.Audit.Received(1).LogAsync(AuditAction.UserUnlocked, AuditEntityType.User, w.World.Cashier.Id.ToString(),
            Arg.Any<object?>(), Arg.Any<object?>(), w.World.Owner.Id, Arg.Any<CancellationToken>());
    }

    [SqlFact]
    public async Task TheUserListShowsWhoIsLocked_FiltersByIt_AndCountsIt()
    {
        await using var w = await WithDisposeAsync(await SeedAsync());
        await LockAsync(w.World);

        await using var db = w.World.Database.CreateContext();
        var handler = new GetPagedUsersHandler(db, TestRequest.As(w.World.Owner.Id), Throttle(w.World, db));

        var all = await handler.Handle(new GetPagedUsersQuery(), CancellationToken.None);
        all.Items.Single(u => u.Username == "ana.reyes").IsLocked.ShouldBeTrue();
        all.Items.Single(u => u.Username == "owner").IsLocked.ShouldBeFalse();
        all.Facets!["locked"].ShouldBe(1);

        var onlyLocked = await handler.Handle(new GetPagedUsersQuery(IsLocked: true), CancellationToken.None);
        onlyLocked.Items.Select(u => u.Username).ShouldBe(["ana.reyes"]);

        w.World.Clock.Utc = w.World.Clock.Utc.AddMinutes(16);
        var later = await handler.Handle(new GetPagedUsersQuery(), CancellationToken.None);
        later.Items.ShouldAllBe(u => !u.IsLocked);
    }

    [SqlFact]
    public async Task ChangePasswordCountsTowardsTheSameLock()
    {
        await using var w = await WithDisposeAsync(await SeedAsync());
        for (var i = 0; i < LoginLockoutRules.MaxFailures - 1; i++)
        {
            await using var db = w.World.Database.CreateContext();
            var handler = new ChangePasswordHandler(db, TestRequest.As(w.World.Cashier.Id), w.World.Audit, Throttle(w.World, db));
            (await handler.Handle(new ChangePasswordCommand { CurrentPassword = "wrong", NewPassword = "new-password-1" }, CancellationToken.None)).ShouldBeFalse();
        }

        await using var last = w.World.Database.CreateContext();
        var fifth = new ChangePasswordHandler(last, TestRequest.As(w.World.Cashier.Id), w.World.Audit, Throttle(w.World, last));
        await Should.ThrowAsync<LoginLockedException>(() => fifth.Handle(new ChangePasswordCommand { CurrentPassword = "wrong", NewPassword = "new-password-1" }, CancellationToken.None));

        await using var signIn = w.World.Database.CreateContext();
        await Should.ThrowAsync<LoginLockedException>(() => Login(w.World, signIn).Handle(new LoginCommand("ana.reyes", Password), CancellationToken.None));
    }

    [SqlFact]
    public async Task OldTriesAreDeleted_RecentOnesStay()
    {
        await using var w = await WithDisposeAsync(await SeedAsync());
        await using var db = w.World.Database.CreateContext();
        var throttle = Throttle(w.World, db);
        await throttle.RecordSuccessAsync("ana.reyes", w.World.Cashier, CancellationToken.None);
        w.World.Clock.Utc = w.World.Clock.Utc.AddDays(31);
        await throttle.RecordSuccessAsync("ana.reyes", w.World.Cashier, CancellationToken.None);

        (await throttle.DeleteOldAsync(w.World.Clock.Utc - LoginAttemptCleanup.Retention, CancellationToken.None)).ShouldBe(1);
    }

    private static async Task<Disposable> WithDisposeAsync(World world) => new(world);

    private sealed class Disposable(World world) : IAsyncDisposable
    {
        public World World { get; } = world;

        public ValueTask DisposeAsync() => World.Database.DisposeAsync();

        public static implicit operator World(Disposable d) => d.World;
    }
}
