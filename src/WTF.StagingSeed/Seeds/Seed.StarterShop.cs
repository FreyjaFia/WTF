using Microsoft.EntityFrameworkCore;
using WTF.Api.Features.Branches;
using WTF.Api.Features.Branding;
using WTF.Api.Features.Orders.Enums;
using WTF.Api.Features.Platform;
using WTF.Api.Features.Subscriptions;
using WTF.Api.Features.Users.Enums;
using WTF.Domain.Entities;
using WTF.Domain.Tenancy;

namespace WTF.StagingSeed;

internal static partial class Seed
{
    private static async Task SeedStarterShopAsync()
    {
        await using var db = new SeedContext(options, starterTenantId);
        if (await db.Tenants.AnyAsync(t => t.Id == starterTenantId))
        {
            return;
        }

        var starter = await db.Plans.FirstOrDefaultAsync(p => p.Code == "starter");
        if (starter is null)
        {
            added.Add("(second shop skipped: there is no Starter plan)");
            return;
        }

        db.Tenants.Add(new Tenant { Id = starterTenantId, Name = "Starter Demo Cafe", Slug = "starter-demo", Status = TenantStatus.Active, CreatedAt = now });
        await db.SaveChangesAsync();

        db.TenantSubscriptions.Add(NewSubscription(starterTenantId, starter.Id, 1));
        await db.SaveChangesAsync();

        await BrandDefaults.SaveAsync(db, starterTenantId, BrandDefaults.For("Starter Demo Cafe"), CancellationToken.None);

        await EnsureBranchesAsync(db, starterTenantId, [("Main", BranchCodes.FromShopName("Starter Demo Cafe"), "7 Bonifacio Street, Pasig City", "02 8777 1450", true)]);

        var ownerUser = NewUser("starterowner", "Mark", "Tan", UserRoleEnum.Owner, starterTenantId);
        var linkUser = NewUser("starter-link", "Customer", "Link", UserRoleEnum.Cashier, starterTenantId);
        linkUser.IsActive = false;
        db.Users.Add(ownerUser);
        db.Users.Add(linkUser);
        await db.SaveChangesAsync();
        await AssignBranchesAsync(db, starterTenantId);

        await using (var transaction = await db.Database.BeginTransactionAsync())
        {
            await TenantCatalogTemplate.CopyAsync(db, starterTenantId, ownerUser.Id, CancellationToken.None);
            await transaction.CommitAsync();
        }

        var drinkCategory = await db.ProductCategories.FirstOrDefaultAsync(c => c.Name == "Drink");
        if (drinkCategory is not null)
        {
            await EnsureProductAsync(db, starterTenantId, ownerUser.Id, "COF-101S", "Espresso", 90m, drinkCategory.Id, null, true, false);
            await EnsureProductAsync(db, starterTenantId, ownerUser.Id, "COF-102S", "Latte", 140m, drinkCategory.Id, null, true, false);
        }

        db.Customers.Add(new Customer
        {
            Id = Guid.NewGuid(),
            FirstName = "Pedro",
            LastName = "Reyes",
            Address = "7 Bonifacio Street, Pasig City",
            IsActive = true,
            CreatedAt = now,
            CreatedBy = ownerUser.Id,
            TenantId = starterTenantId,
        });

        db.TenantInvoices.Add(new TenantInvoice
        {
            Id = Guid.NewGuid(),
            TenantId = starterTenantId,
            PlanId = starter.Id,
            PeriodStart = now,
            PeriodEnd = now.AddMonths(1),
            Months = 1,
            Amount = starter.MonthlyPrice,
            Status = SubscriptionNames.InvoiceOpen,
            DueDate = now.AddDays(7),
            Notes = "First month, paid by bank transfer",
            CreatedAt = now,
        });
        await db.SaveChangesAsync();
        added.Add("second shop 'Starter Demo Cafe' on the Starter plan (owner starterowner, small menu, open invoice)");
    }

    private static async Task SeedStarterBulkAsync()
    {
        await using var db = new SeedContext(options, starterTenantId);
        if (!await db.Tenants.AnyAsync(t => t.Id == starterTenantId) || await db.Orders.CountAsync() >= 40)
        {
            return;
        }

        var random = new Random(77);
        var owner = await db.Users.IgnoreQueryFilters().FirstAsync(u => u.Username == "starterowner");
        var staff = new (string Username, string First, string Last)[] { ("starter.cashier1", "Rowena", "Abad"), ("starter.cashier2", "Jun", "Calderon") };
        var cashiers = new List<User> { owner };
        foreach (var (username, first, last) in staff)
        {
            var user = await db.Users.IgnoreQueryFilters().FirstOrDefaultAsync(u => u.Username == username);
            if (user is null)
            {
                user = NewUser(username, first, last, UserRoleEnum.Cashier, starterTenantId);
                db.Users.Add(user);
            }

            cashiers.Add(user);
        }

        var customers = new Dictionary<string, Customer>();
        foreach (var (first, last, address) in new[] { ("Pedro", "Reyes", "7 Bonifacio Street, Pasig City"), ("Lourdes", "Tiu", "88 Scout Tuazon Street, Quezon City"), ("Ariel", "Macapagal", "14 Sampaguita Road, Marikina City"), ("Gemma", "Sarmiento", (string?)null) })
        {
            var customer = await db.Customers.FirstOrDefaultAsync(c => c.FirstName == first && c.LastName == last);
            if (customer is null)
            {
                customer = new Customer { Id = Guid.NewGuid(), FirstName = first, LastName = last, Address = address, IsActive = true, CreatedAt = now.AddDays(-10), CreatedBy = owner.Id, TenantId = starterTenantId };
                db.Customers.Add(customer);
            }

            customers[first] = customer;
        }

        await db.SaveChangesAsync();
        await AssignBranchesAsync(db, starterTenantId);

        var products = await db.Products.Where(p => !p.IsAddOn && p.IsActive).ToDictionaryAsync(p => p.Name);
        var names = products.Keys.ToList();
        var statusIds = await db.Statuses.Select(s => s.Id).ToListAsync();
        var noAddOns = new Dictionary<string, Product>();
        var customerKeys = customers.Keys.ToList();
        for (var o = 0; o < 45; o++)
        {
            var lines = new[] { new OrderLineSpec(names[random.Next(names.Count)], random.Next(1, 3), []) };
            var status = random.Next(100) < 90 ? OrderStatusEnum.Completed : OrderStatusEnum.Cancelled;
            var payment = status == OrderStatusEnum.Completed ? (random.Next(100) < 60 ? PaymentMethodEnum.Cash : PaymentMethodEnum.GCash) : (PaymentMethodEnum?)null;
            var customer = random.Next(100) < 35 ? customerKeys[random.Next(customerKeys.Count)] : null;
            var spec = new OrderSpec($"starter order {o}", null, status, payment, customer, -(3 + o * 14 + random.Next(0, 9)), lines);
            if (!statusIds.Contains((int)spec.Status))
            {
                continue;
            }

            AddOrder(db, spec, products, noAddOns, customers, cashiers[random.Next(cashiers.Count)], starterTenantId, now, false);
            await db.SaveChangesAsync();
        }

        added.Add("Starter Demo Cafe: 2 more staff, 3 more customers and 45 orders over the last month");
    }
}
