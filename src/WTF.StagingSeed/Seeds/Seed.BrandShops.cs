using Microsoft.EntityFrameworkCore;
using WTF.Api.Features.Branches;
using WTF.Api.Features.Branding;
using WTF.Api.Features.Orders.Enums;
using WTF.Api.Features.Platform;
using WTF.Api.Features.Users.Enums;
using WTF.Domain.Entities;
using WTF.Domain.Tenancy;

namespace WTF.StagingSeed;

// White labeling demo: the main shop gets its contact and login lines, and two more shops show a custom colour with a
// style: Kapeng Tagpuan (Pro, teal, Cafe style) and Hiraya Roasters (Business, indigo, no "Powered by").
internal static partial class Seed
{
    private sealed record BrandShop(
        Guid Id, string Name, string Slug, string PlanCode, string Owner, string OwnerFirst, string OwnerLast,
        string Address, string Phone, string Email, string Color, string Theme, string Headline, string Footer, string Website,
        string ReceiptHeader, string ReceiptFooter, string? Registration);

    private static readonly BrandShop[] brandShops =
    [
        new(new Guid("00000000-0000-0000-0000-0000000000b1"), "Kapeng Tagpuan", "kapeng-tagpuan", "pro", "tagpuan.owner", "Marites", "Dela Cruz",
            "12 Tomas Morato Avenue, Quezon City", "0917 555 0142", "hello@kapengtagpuan.example", "#0f766e", "cafe",
            "Kape para sa buong barangay", "Bukas araw-araw, 7 AM hanggang 9 PM", "https://kapengtagpuan.example",
            "Salamat po at bumalik kayo!", "Hanggang sa susunod na kape.", null),
        new(new Guid("00000000-0000-0000-0000-0000000000b2"), "Hiraya Roasters", "hiraya-roasters", "business", "hiraya.owner", "Gabriel", "Soriano",
            "88 Jupiter Street, Makati City", "02 8844 2210", "orders@hirayaroasters.example", "#3730a3", "light",
            "Small-batch coffee, roasted in Makati", "Single-origin beans from Benguet, Sagada and Bukidnon", "https://hirayaroasters.example",
            "Thank you for choosing Hiraya.", "Questions about your order? Email orders@hirayaroasters.example", "TIN 123-456-789-000 (non-VAT)"),
    ];

    private static async Task SeedBrandShopsAsync()
    {
        await SeedMainShopBrandAsync();
        foreach (var shop in brandShops)
        {
            await SeedBrandShopAsync(shop);
        }
    }

    private static async Task SeedMainShopBrandAsync()
    {
        await using var db = new SeedContext(options, shopId);
        var settings = await db.TenantSettings.FirstOrDefaultAsync(s => s.TenantId == shopId);
        if (settings is null)
        {
            return;
        }

        var changed = false;
        settings.WebsiteUrl = Fill(settings.WebsiteUrl, "https://waketastefocus.example", ref changed);
        settings.LoginHeadline = Fill(settings.LoginHeadline, "Wake. Taste. Focus.", ref changed);
        settings.FooterText = Fill(settings.FooterText, "Open daily, 6 AM to 10 PM", ref changed);
        settings.Email = Fill(settings.Email, "hello@waketastefocus.example", ref changed);
        settings.RegistrationText = Fill(settings.RegistrationText, "TIN 009-876-543-000 (non-VAT)", ref changed);
        if (changed)
        {
            await db.SaveChangesAsync();
            added.Add("main shop brand lines (website, login headline, footer, registration)");
        }
    }

    private static async Task SeedBrandShopAsync(BrandShop shop)
    {
        await using var db = new SeedContext(options, shop.Id);
        if (await db.Tenants.AnyAsync(t => t.Id == shop.Id))
        {
            return;
        }

        var plan = await db.Plans.FirstOrDefaultAsync(p => p.Code == shop.PlanCode);
        if (plan is null)
        {
            added.Add($"({shop.Name} skipped: there is no {shop.PlanCode} plan)");
            return;
        }

        db.Tenants.Add(new Tenant { Id = shop.Id, Name = shop.Name, Slug = shop.Slug, Status = TenantStatus.Active, CreatedAt = now });
        await db.SaveChangesAsync();
        db.TenantSubscriptions.Add(NewSubscription(shop.Id, plan.Id, 3));
        await db.SaveChangesAsync();

        var brand = BrandDefaults.For(shop.Name) with
        {
            Address = shop.Address,
            Phone = shop.Phone,
            Email = shop.Email,
            ReceiptHeader = shop.ReceiptHeader,
            ReceiptFooter = shop.ReceiptFooter,
            RegistrationText = shop.Registration,
            PrimaryColor = shop.Color,
            ThemeBase = shop.Theme,
            LoginHeadline = shop.Headline,
            FooterText = shop.Footer,
            WebsiteUrl = shop.Website,
        };
        await BrandDefaults.SaveAsync(db, shop.Id, brand, CancellationToken.None);
        await EnsureBranchesAsync(db, shop.Id, [("Main", BranchCodes.FromShopName(shop.Name), shop.Address, shop.Phone, true)]);

        var owner = NewUser(shop.Owner, shop.OwnerFirst, shop.OwnerLast, UserRoleEnum.Owner, shop.Id);
        var cashier = NewUser(shop.Owner.Split('.')[0] + ".cashier", "Angel", "Pascual", UserRoleEnum.Cashier, shop.Id);
        db.Users.Add(owner);
        db.Users.Add(cashier);
        await db.SaveChangesAsync();
        await AssignBranchesAsync(db, shop.Id);

        await using (var transaction = await db.Database.BeginTransactionAsync())
        {
            await TenantCatalogTemplate.CopyAsync(db, shop.Id, owner.Id, CancellationToken.None);
            await transaction.CommitAsync();
        }

        var customers = new Dictionary<string, Customer>();
        foreach (var (first, last, address) in new[] { ("Teresa", "Villareal", "21 Maginhawa Street, Quezon City"), ("Dominic", "Ocampo", "5 Kalayaan Avenue, Makati City") })
        {
            var customer = new Customer { Id = Guid.NewGuid(), FirstName = first, LastName = last, Address = address, IsActive = true, CreatedAt = now.AddDays(-9), CreatedBy = owner.Id, TenantId = shop.Id };
            db.Customers.Add(customer);
            customers[first] = customer;
        }

        await db.SaveChangesAsync();

        var products = await db.Products.Where(p => !p.IsAddOn && p.IsActive).OrderBy(p => p.Code).ToDictionaryAsync(p => p.Name);
        var names = products.Keys.ToList();
        var noAddOns = new Dictionary<string, Product>();
        for (var o = 0; o < 6 && names.Count > 0; o++)
        {
            var lines = new[] { new OrderLineSpec(names[o % names.Count], 1 + o % 2, []), new OrderLineSpec(names[(o + 2) % names.Count], 1, []) };
            var payment = o % 2 == 0 ? PaymentMethodEnum.Cash : PaymentMethodEnum.GCash;
            var customer = o % 3 == 0 ? "Teresa" : o % 3 == 1 ? "Dominic" : null;
            var spec = new OrderSpec($"{shop.Slug} order {o}", null, OrderStatusEnum.Completed, payment, customer, -(6 + o * 20), lines);
            AddOrder(db, spec, products, noAddOns, customers, o % 2 == 0 ? owner : cashier, shop.Id, now, false);
            await db.SaveChangesAsync();
        }

        added.Add($"{shop.Name}: {plan.Name} plan, brand colour {shop.Color} ({shop.Theme} style), owner {shop.Owner}, 6 orders");
    }
}
