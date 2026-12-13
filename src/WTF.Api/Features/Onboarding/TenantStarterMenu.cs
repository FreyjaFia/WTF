using Microsoft.EntityFrameworkCore;
using WTF.Api.Common.Catalog;
using WTF.Api.Features.Onboarding.DTOs;
using WTF.Domain.Data;
using WTF.Domain.Entities;

namespace WTF.Api.Features.Onboarding;

public sealed record StarterProduct(string Key, string Name, string Code, string Category, decimal Price, string Description);

// The coffee shop starter menu, kept in code so it is reviewed with the release and never depends on what some live shop
// has edited. The prices are examples: the products are created hidden until the owner presses "Publish menu".
public static class TenantStarterMenu
{
    public static readonly IReadOnlyList<string> Categories = ["Coffee", "Non-Coffee", "Pastries", "Meals"];

    public static readonly IReadOnlyList<StarterProduct> Products =
    [
        new("coffee.espresso", "Espresso", "ESP", "Coffee", 90m, "Double shot, short and strong."),
        new("coffee.americano", "Americano", "AMER", "Coffee", 110m, "Espresso with hot or iced water."),
        new("coffee.cappuccino", "Cappuccino", "CAPP", "Coffee", 130m, "Espresso, steamed milk and thick foam."),
        new("coffee.latte", "Cafe Latte", "LATTE", "Coffee", 135m, "Espresso with plenty of steamed milk."),
        new("coffee.flatwhite", "Flat White", "FLAT", "Coffee", 140m, "Double ristretto with velvety milk."),
        new("coffee.spanish", "Spanish Latte", "SPAN", "Coffee", 150m, "Latte sweetened with condensed milk."),
        new("coffee.caramel", "Caramel Macchiato", "CARA", "Coffee", 155m, "Vanilla, milk, espresso and caramel drizzle."),
        new("coffee.mocha", "Mocha", "MOCHA", "Coffee", 150m, "Espresso, chocolate and steamed milk."),
        new("coffee.barako", "Kapeng Barako", "BARAKO", "Coffee", 100m, "Brewed Batangas barako, strong and bold."),
        new("coffee.iced", "Iced Coffee", "ICED", "Coffee", 120m, "Cold brew over ice with fresh milk."),
        new("drink.matcha", "Matcha Latte", "MATCHA", "Non-Coffee", 145m, "Ceremonial matcha with milk."),
        new("drink.chocolate", "Hot Chocolate", "HOTCHOC", "Non-Coffee", 120m, "Thick drinking chocolate."),
        new("drink.strawberry", "Strawberry Milk", "STRAW", "Non-Coffee", 130m, "Fresh milk with strawberry puree."),
        new("drink.lemontea", "Iced Lemon Tea", "LEMON", "Non-Coffee", 95m, "House black tea with lemon."),
        new("drink.chai", "Chai Latte", "CHAI", "Non-Coffee", 135m, "Spiced tea with steamed milk."),
        new("drink.water", "Bottled Water", "WATER", "Non-Coffee", 35m, "500 ml purified water."),
        new("pastry.croissant", "Butter Croissant", "CROIS", "Pastries", 85m, "Baked fresh every morning."),
        new("pastry.ensaymada", "Ensaymada", "ENSAY", "Pastries", 75m, "Soft brioche with butter and cheese."),
        new("pastry.bananabread", "Banana Bread Slice", "BANANA", "Pastries", 90m, "Moist banana bread with walnuts."),
        new("pastry.cookie", "Chocolate Chip Cookie", "COOKIE", "Pastries", 70m, "Chewy, with dark chocolate chunks."),
        new("pastry.muffin", "Blueberry Muffin", "MUFFIN", "Pastries", 95m, "Buttery muffin with blueberries."),
        new("meal.tunamelt", "Tuna Melt Sandwich", "TUNA", "Meals", 165m, "Toasted sourdough with tuna and cheese."),
        new("meal.hamcheese", "Ham and Cheese Sandwich", "HAMCHZ", "Meals", 155m, "Pressed sandwich with ham and cheddar."),
        new("meal.chicken", "Chicken Sandwich", "CHICKEN", "Meals", 175m, "Crispy chicken, lettuce and house mayo."),
        new("meal.tapsilog", "Tapsilog", "TAPSI", "Meals", 195m, "Beef tapa, garlic rice and fried egg.")
    ];

    public static StarterPreviewDto Preview() =>
        new(Categories.Count, Products.Count, [.. Products.Where(p => p.Key is "coffee.latte" or "coffee.spanish" or "pastry.croissant" or "meal.tapsilog").Select(p => p.Name)]);

    // Matches by key, so a second run adds nothing and never touches what the owner edited. Nothing is ever deleted.
    public static async Task<int> ApplyAsync(WTFDbContext db, Guid tenantId, Guid createdBy, CancellationToken cancellationToken)
    {
        var now = DateTime.UtcNow;
        var existingKeys = (await db.Products.IgnoreQueryFilters().AsNoTracking()
            .Where(p => p.TenantId == tenantId && p.TemplateKey != null)
            .Select(p => p.TemplateKey!).ToListAsync(cancellationToken)).ToHashSet(StringComparer.Ordinal);
        var usedCodes = (await db.Products.IgnoreQueryFilters().AsNoTracking()
            .Where(p => p.TenantId == tenantId).Select(p => p.Code).ToListAsync(cancellationToken)).ToHashSet(StringComparer.OrdinalIgnoreCase);

        var categories = await db.ProductCategories.IgnoreQueryFilters()
            .Where(c => c.TenantId == tenantId).ToListAsync(cancellationToken);
        var nextCategoryId = (await db.ProductCategories.IgnoreQueryFilters().MaxAsync(c => (int?)c.Id, cancellationToken) ?? 0) + 1;
        var nextSort = categories.Count == 0 ? 1 : categories.Max(c => c.SortOrder) + 1;

        var categoryIds = new Dictionary<string, int>(StringComparer.OrdinalIgnoreCase);
        foreach (var name in Categories)
        {
            var found = categories.FirstOrDefault(c => string.Equals(c.Name, name, StringComparison.OrdinalIgnoreCase) && c.IsActive);
            if (found is null)
            {
                found = new ProductCategory { Id = nextCategoryId++, TenantId = tenantId, Name = name, SortOrder = nextSort++, IsActive = true, CreatedAt = now };
                db.ProductCategories.Add(found);
            }

            categoryIds[name] = found.Id;
        }

        var added = 0;
        foreach (var template in Products.Where(p => !existingKeys.Contains(p.Key)))
        {
            var product = new Product
            {
                Id = Guid.NewGuid(),
                TenantId = tenantId,
                Name = template.Name,
                Code = FreeCode(template.Code, usedCodes),
                Description = template.Description,
                Price = template.Price,
                CategoryId = categoryIds[template.Category],
                IsAddOn = false,
                IsActive = false,
                IsSeniorPwdEligible = true,
                TemplateKey = template.Key,
                CreatedAt = now,
                CreatedBy = createdBy
            };

            db.Products.Add(product);
            CatalogChangeRecorder.RecordProduct(db, product, createdBy);
            added++;
        }

        await db.SaveChangesAsync(cancellationToken);
        return added;
    }

    public static async Task<int> PublishAsync(WTFDbContext db, Guid tenantId, Guid changedBy, CancellationToken cancellationToken)
    {
        var hidden = await db.Products.IgnoreQueryFilters()
            .Where(p => p.TenantId == tenantId && !p.IsActive && p.TemplateKey != null).ToListAsync(cancellationToken);
        var now = DateTime.UtcNow;
        foreach (var product in hidden)
        {
            product.IsActive = true;
            product.UpdatedAt = now;
            product.UpdatedBy = changedBy;
            CatalogChangeRecorder.RecordProduct(db, product, changedBy);
        }

        await db.SaveChangesAsync(cancellationToken);
        return hidden.Count;
    }

    private static string FreeCode(string wanted, HashSet<string> used)
    {
        var code = wanted;
        var n = 2;
        while (used.Contains(code))
        {
            var suffix = n++.ToString();
            code = wanted[..Math.Min(wanted.Length, 10 - suffix.Length)] + suffix;
        }

        used.Add(code);
        return code;
    }
}

