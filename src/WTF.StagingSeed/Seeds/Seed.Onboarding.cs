using Microsoft.AspNetCore.Http;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Options;
using WTF.Api.Features.Onboarding;
using WTF.Api.Features.Orders.Enums;
using WTF.Api.Features.Platform;
using WTF.Api.Features.Subscriptions;
using WTF.Api.Features.Users.Enums;
using WTF.Api.Services;
using WTF.Domain.Entities;

namespace WTF.StagingSeed;

internal static partial class Seed
{
    private static async Task SeedOnboardingShopsAsync()
    {
        var shops = new OnboardingShop[]
        {
            new("tahanan-coffee", "Tahanan Coffee Co.", "tahanan.owner", "Liza", "Mendoza", "0917 555 0142", "21 Kamuning Road, Quezon City", 0, InviteStyle.Open, true, 0, 0, false),
            new("sulyap-espresso", "Sulyap Espresso Bar", "sulyap.owner", "Dennis", "Bautista", "0928 555 0187", "5 Session Road, Baguio City", 3, InviteStyle.Accepted, true, 1, 0, true),
            new("bahay-kape", "Bahay Kape", "bahay.owner", "Marites", "Dela Cruz", "0919 555 0163", "88 Lakandula Street, Tondo, Manila", 12, InviteStyle.Accepted, true, 1, 6, true),
            new("lakbay-brew", "Lakbay Brew", "lakbay.owner", "Jericho", "Santos", null, null, 9, InviteStyle.Expired, false, 0, 0, false)
        };

        foreach (var shop in shops)
        {
            await using var db = new SeedContext(options, shopId);
            if (await db.Tenants.AnyAsync(t => t.Slug == shop.Slug))
            {
                continue;
            }

            if (!await db.Plans.AnyAsync(p => p.Code == "starter"))
            {
                added.Add("(onboarding shops skipped: there is no Starter plan)");
                return;
            }

            var created = await new CreateTenantHandler(db, new PlatformAuditService(db, new HttpContextAccessor()), Options.Create(new SubscriptionOptions()), new ConfigurationBuilder().Build())
                .Handle(new CreateTenantCommand(shop.Name, shop.Slug, shop.First, shop.Last, shop.OwnerUsername, true, "starter", true), CancellationToken.None);
            var tenantId = created.Tenant.Id;

            await using var s = new SeedContext(options, tenantId);
            var tenant = await s.Tenants.FirstAsync(t => t.Id == tenantId);
            tenant.CreatedAt = now.AddDays(-shop.DaysAgo);
            var owner = await s.Users.IgnoreQueryFilters().FirstAsync(u => u.TenantId == tenantId && u.Username == shop.OwnerUsername);
            owner.CreatedAt = tenant.CreatedAt;
            var onboarding = await s.TenantOnboardings.FirstAsync();
            onboarding.StartedAt = tenant.CreatedAt;
            var invite = await s.OwnerInvites.IgnoreQueryFilters().FirstAsync(i => i.TenantId == tenantId);
            invite.CreatedAt = tenant.CreatedAt;
            invite.ExpiresAt = shop.Invite == InviteStyle.Expired ? tenant.CreatedAt.AddHours(72) : now.AddHours(48);

            if (shop.Invite == InviteStyle.Accepted)
            {
                invite.UsedAt = tenant.CreatedAt.AddHours(5);
                owner.PasswordHash = hash;
                owner.MustChangePassword = false;
                onboarding.WizardCompletedAt = tenant.CreatedAt.AddHours(6);
            }

            var settings = await s.TenantSettings.FirstAsync();
            if (shop.Phone is not null)
            {
                settings.Phone = shop.Phone;
                settings.Address = shop.Address;
            }

            await s.SaveChangesAsync();

            if (shop.ShopStarterMenu)
            {
                await TenantStarterMenu.ApplyAsync(s, tenantId, owner.Id, CancellationToken.None);
                onboarding.StarterMenu = 2;
                if (shop.PublishMenu)
                {
                    await TenantStarterMenu.PublishAsync(s, tenantId, owner.Id, CancellationToken.None);
                    onboarding.MenuPublishedAt = tenant.CreatedAt.AddHours(8);
                }

                await s.SaveChangesAsync();
            }

            for (var i = 0; i < shop.Cashiers; i++)
            {
                var cashier = NewUser(shop.Slug.Split('-')[0] + ".cashier", i == 0 ? "Rowena" : "Jun", i == 0 ? "Abad" : "Calderon", UserRoleEnum.Cashier, tenantId);
                cashier.CreatedAt = tenant.CreatedAt.AddHours(10);
                s.Users.Add(cashier);
            }

            await s.SaveChangesAsync();
            await AssignBranchesAsync(s, tenantId);

            if (shop.Orders > 0)
            {
                var products = await s.Products.Where(p => !p.IsAddOn && p.IsActive).ToDictionaryAsync(p => p.Name);
                var cashierUser = await s.Users.IgnoreQueryFilters().FirstAsync(u => u.TenantId == tenantId && u.RoleId == (int)UserRoleEnum.Cashier && u.IsActive);
                var noAddOns = new Dictionary<string, Product>();
                var noCustomers = new Dictionary<string, Customer>();
                var menu = new[] { "Cafe Latte", "Spanish Latte", "Butter Croissant", "Tapsilog", "Kapeng Barako", "Ensaymada" };
                for (var o = 0; o < shop.Orders; o++)
                {
                    var lines = new[] { new OrderLineSpec(menu[o % menu.Length], 1 + o % 2, []) };
                    var spec = new OrderSpec($"onboarding order {o}", null, OrderStatusEnum.Completed, o % 2 == 0 ? PaymentMethodEnum.Cash : PaymentMethodEnum.GCash, null, -(24 * (shop.DaysAgo - 2) - o * 5), lines);
                    AddOrder(s, spec, products, noAddOns, noCustomers, cashierUser, tenantId, now, false);
                    await s.SaveChangesAsync();
                }
            }

            added.Add($"onboarding shop '{shop.Name}' ({shop.Slug}, owner {shop.OwnerUsername})");
        }
    }
}

internal enum InviteStyle
{
    Open,
    Accepted,
    Expired,
}

internal sealed record OnboardingShop(
    string Slug, string Name, string OwnerUsername, string First, string Last, string? Phone, string? Address, int DaysAgo,
    InviteStyle Invite, bool ShopStarterMenu, int Cashiers, int Orders, bool PublishMenu);
