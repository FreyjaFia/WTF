using System.Collections.Concurrent;
using Microsoft.Data.SqlClient;
using Microsoft.EntityFrameworkCore;
using WTF.Api.Features.Orders.Enums;
using WTF.Api.Features.Users.Enums;
using WTF.Domain.Data;
using WTF.Domain.Entities;
using WTF.Domain.Tenancy;

namespace WTF.Tests.Infrastructure;

// A throw-away SQL Server database named WTF_Test_<random>, built from the EF model (tables, keys, unique
// indexes, the OrderNumberSeq sequence and column defaults) and dropped on dispose. Use it for behavior that
// the in-memory provider cannot show: transactions, constraints, collation, SQL translation, defaults.
//
//
// The schema comes from the EF model, not from tools/sql (those scripts are incremental, there is no baseline).
internal sealed class SqlTestDatabase : IAsyncDisposable
{
    private const string Prefix = "WTF_Test_";
    private static readonly ConcurrentBag<Task> PendingDrops = [];
    private static int _staleDatabasesDropped;

    private readonly string _connectionString;

    static SqlTestDatabase()
    {
        AppDomain.CurrentDomain.ProcessExit += (_, _) => Task.WaitAll(PendingDrops.ToArray(), TimeSpan.FromMinutes(2));
    }

    private SqlTestDatabase(string name, string connectionString)
    {
        Name = name;
        _connectionString = connectionString;
    }

    public string Name { get; }

    public string ConnectionString => _connectionString;

    public static async Task<SqlTestDatabase> CreateAsync(bool seedLookups = true)
    {
        await DropStaleDatabasesOnceAsync();

        var name = Prefix + Guid.NewGuid().ToString("N");
        var builder = new SqlConnectionStringBuilder(SqlServerAvailability.ServerConnectionString)
        {
            InitialCatalog = name,
        };

        var database = new SqlTestDatabase(name, builder.ConnectionString);
        try
        {
            await using (var db = database.CreateContext())
            {
                await db.Database.EnsureCreatedAsync();

                // 20261108_add_tenants.sql creates tenant #1 in the real database; the foreign keys need it here too.
                db.Tenants.Add(new Tenant
                {
                    Id = TenantDefaults.DefaultTenantId,
                    Name = "WTF",
                    Slug = "wtf",
                    Status = 2,
                    CreatedAt = DateTime.UtcNow,
                });
                db.Branches.Add(MainBranch(TenantDefaults.DefaultTenantId));
                await db.SaveChangesAsync();
            }

            if (seedLookups)
            {
                await database.SeedLookupsAsync();
            }

            return database;
        }
        catch
        {
            // The caller never receives the database, so nobody else can drop it.
            await database.DisposeAsync();
            throw;
        }
    }

    public static Branch MainBranch(Guid tenantId, string code = "MAIN") => new()
    {
        Id = Guid.NewGuid(),
        TenantId = tenantId,
        Name = "Main",
        Code = code,
        TimeZone = "Asia/Manila",
        IsActive = true,
        IsMain = true,
        CreatedAt = DateTime.UtcNow,
    };

    public WTFDbContext CreateContext()
    {
        var options = new DbContextOptionsBuilder<WTFDbContext>()
            .UseSqlServer(_connectionString)
            .EnableSensitiveDataLogging()
            .Options;

        return new SqlServerWtfDbContext(options);
    }

    public WTFDbContext CreateContext(ICurrentTenant tenant)
    {
        var options = new DbContextOptionsBuilder<WTFDbContext>()
            .UseSqlServer(_connectionString)
            .EnableSensitiveDataLogging()
            .Options;

        return new SqlServerWtfDbContext(options, tenant);
    }

    public WTFDbContext CreateContext(ICurrentTenant tenant, ICurrentBranch branch)
    {
        var options = new DbContextOptionsBuilder<WTFDbContext>()
            .UseSqlServer(_connectionString)
            .EnableSensitiveDataLogging()
            .Options;

        return new SqlServerWtfDbContext(options, tenant, branch);
    }

    private async Task SeedLookupsAsync()
    {
        await using var db = CreateContext();
        await db.Database.OpenConnectionAsync(); // keep one connection so IDENTITY_INSERT applies to the inserts below

        await InsertAsync(db, Named<OrderStatusEnum, Status>(
            (id, name) => new Status { Id = id, Name = name }, skip: OrderStatusEnum.All));
        await InsertAsync(db, Named<PaymentMethodEnum, PaymentMethod>(
            (id, name) => new PaymentMethod { Id = id, Name = name }));
        await InsertAsync(db, CatalogSeed.Categories());
        await InsertAsync(db, CatalogSeed.SubCategories());
        await InsertAsync(db, CatalogSeed.AddOnTypes());
        await InsertAsync(db, Named<UserRoleEnum, UserRole>(
            (id, name) => new UserRole { Id = id, Name = name, IsSystem = true }));
    }

    private static async Task InsertAsync<TEntity>(WTFDbContext db, List<TEntity> rows)
        where TEntity : class
    {
        var table = db.Model.FindEntityType(typeof(TEntity))!.GetTableName()!;
        var hasIdentity = await db.Database
            .SqlQueryRaw<int>($"SELECT CAST(OBJECTPROPERTY(OBJECT_ID(N'dbo.{table}'), 'TableHasIdentity') AS int) AS [Value]")
            .SingleAsync() == 1;

        if (hasIdentity)
        {
            await db.Database.ExecuteSqlRawAsync($"SET IDENTITY_INSERT [dbo].[{table}] ON");
        }

        db.Set<TEntity>().AddRange(rows);
        await db.SaveChangesAsync();

        if (hasIdentity)
        {
            await db.Database.ExecuteSqlRawAsync($"SET IDENTITY_INSERT [dbo].[{table}] OFF");
        }
    }

    private static List<TEntity> Named<TEnum, TEntity>(Func<int, string, TEntity> create, TEnum? skip = null)
        where TEnum : struct, Enum
    {
        return Enum.GetValues<TEnum>()
            .Where(value => skip is null || !EqualityComparer<TEnum>.Default.Equals(value, skip.Value))
            .Select(value => create(Convert.ToInt32(value), value.ToString()))
            .ToList();
    }

    // Dropping a database takes about 3 seconds (SQL Server waits for the pooled connections to go away), which was
    // spent by every test one after another. The drop now runs in the background and the test run waits for the
    // drops that are still going when the process ends.
    public ValueTask DisposeAsync()
    {
        PendingDrops.Add(Task.Run(DropAsync));
        return ValueTask.CompletedTask;
    }

    private async Task DropAsync()
    {
        try
        {
            await using var master = new SqlConnection(MasterConnectionString());
            await master.OpenAsync();
            await using var command = master.CreateCommand();
            // Close any pooled connections first, otherwise DROP DATABASE fails with "in use".
            command.CommandText = $"ALTER DATABASE [{Name}] SET SINGLE_USER WITH ROLLBACK IMMEDIATE; DROP DATABASE [{Name}];";
            await command.ExecuteNonQueryAsync();
        }
        catch (SqlException)
        {
            // Best effort: a leftover database is removed by DropStaleDatabasesOnceAsync on a later run.
        }
    }

    private static string MasterConnectionString() =>
        new SqlConnectionStringBuilder(SqlServerAvailability.ServerConnectionString) { InitialCatalog = "master" }
            .ConnectionString;

    private static async Task DropStaleDatabasesOnceAsync()
    {
        if (Interlocked.Exchange(ref _staleDatabasesDropped, 1) == 1)
        {
            return;
        }

        try
        {
            await using var master = new SqlConnection(MasterConnectionString());
            await master.OpenAsync();

            var stale = new List<string>();
            await using (var list = master.CreateCommand())
            {
                list.CommandText = "SELECT name FROM sys.databases WHERE name LIKE 'WTF[_]Test[_]%' AND create_date < DATEADD(HOUR, -1, GETDATE())";
                await using var reader = await list.ExecuteReaderAsync();
                while (await reader.ReadAsync())
                {
                    stale.Add(reader.GetString(0));
                }
            }

            foreach (var name in stale)
            {
                await using var drop = master.CreateCommand();
                drop.CommandText = $"ALTER DATABASE [{name}] SET SINGLE_USER WITH ROLLBACK IMMEDIATE; DROP DATABASE [{name}];";
                await drop.ExecuteNonQueryAsync();
            }
        }
        catch (SqlException)
        {
            // Not fatal: cleanup is best effort.
        }
    }

    private sealed class SqlServerWtfDbContext : WTFDbContext
    {
        public SqlServerWtfDbContext(DbContextOptions<WTFDbContext> options)
            : base(options)
        {
        }

        public SqlServerWtfDbContext(DbContextOptions<WTFDbContext> options, ICurrentTenant tenant)
            : base(options, tenant)
        {
        }

        public SqlServerWtfDbContext(DbContextOptions<WTFDbContext> options, ICurrentTenant tenant, ICurrentBranch branch)
            : base(options, tenant, branch)
        {
        }

        public override int SaveChanges(bool acceptAllChangesOnSuccess)
        {
            LegacyStockSeeding.AddMainBranchRows(this);
            return base.SaveChanges(acceptAllChangesOnSuccess);
        }

        public override Task<int> SaveChangesAsync(bool acceptAllChangesOnSuccess, CancellationToken cancellationToken = default)
        {
            LegacyStockSeeding.AddMainBranchRows(this);
            return base.SaveChangesAsync(acceptAllChangesOnSuccess, cancellationToken);
        }

        protected override void OnConfiguring(DbContextOptionsBuilder optionsBuilder)
        {
            // Intentionally empty: the provider and connection are already configured through the options.
        }
    }
}
