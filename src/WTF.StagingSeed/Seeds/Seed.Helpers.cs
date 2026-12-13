using Microsoft.EntityFrameworkCore;
using WTF.Api.Features.Branches.Enums;
using WTF.Api.Features.Orders.Enums;
using WTF.Api.Features.Users.Enums;
using WTF.Calculations.Orders;
using WTF.Domain.Data;
using WTF.Domain.Entities;

namespace WTF.StagingSeed;

internal static partial class Seed
{
    private static async Task EnsureBranchesAsync(WTFDbContext db, Guid tenantId, (string Name, string Code, string? Address, string? Phone, bool IsMain)[] branches)
    {
        foreach (var (name, code, address, phone, isMain) in branches)
        {
            if (await db.Branches.IgnoreQueryFilters().AnyAsync(b => b.TenantId == tenantId && b.Code == code))
            {
                continue;
            }

            var existingMain = isMain ? await db.Branches.IgnoreQueryFilters().FirstOrDefaultAsync(b => b.TenantId == tenantId && b.IsMain) : null;
            if (existingMain is not null)
            {
                // The branches script already gave the shop its Main branch; the demo shop uses that one under its real name.
                existingMain.Name = name;
                existingMain.Code = code;
                existingMain.Address = address;
                existingMain.Phone = phone;
                added.Add($"branch {name} ({code})");
                continue;
            }

            db.Branches.Add(new Branch
            {
                Id = Guid.NewGuid(),
                TenantId = tenantId,
                Name = name,
                Code = code,
                Address = address,
                Phone = phone,
                TimeZone = "Asia/Manila",
                IsActive = true,
                IsMain = isMain,
                CreatedAt = now.AddDays(-45),
            });
            added.Add($"branch {name} ({code})");
        }

        await db.SaveChangesAsync();
    }

    // Cashiers, stock managers and kitchen staff work in one branch each, spread across the branches in turn; the BGC branch manager
    // is an Admin limited to BGC; everyone else sees all of them.
    private static async Task AssignBranchesAsync(WTFDbContext db, Guid tenantId)
    {
        var branches = await db.Branches.IgnoreQueryFilters()
            .Where(b => b.TenantId == tenantId && b.IsActive)
            .OrderByDescending(b => b.IsMain).ThenBy(b => b.Code)
            .ToListAsync();
        if (branches.Count == 0)
        {
            return;
        }

        var main = branches[0];
        var users = await db.Users.IgnoreQueryFilters()
            .Where(u => u.TenantId == tenantId && u.DefaultBranchId == null)
            .OrderBy(u => u.Username)
            .ToListAsync();
        var turn = 0;
        foreach (var user in users)
        {
            var isBranchManager = user.Username == BranchManagerUsername;
            var single = isBranchManager || user.RoleId is (int)UserRoleEnum.Cashier or (int)UserRoleEnum.StockManager or (int)UserRoleEnum.Kitchen;
            var branch = isBranchManager
                ? branches.FirstOrDefault(b => b.Code == "BGC") ?? branches[^1]
                : single ? branches[turn++ % branches.Count] : main;
            user.DefaultBranchId = branch.Id;
            user.BranchScope = (byte)(single ? BranchScopeEnum.Selected : BranchScopeEnum.All);
            if (single)
            {
                db.UserBranches.Add(new UserBranch { UserId = user.Id, BranchId = branch.Id, CreatedAt = now });
            }
        }

        if (users.Count > 0)
        {
            await db.SaveChangesAsync();
        }
    }

    private static TenantSubscription NewSubscription(Guid tenantId, int planId, int months) => new()
    {
        TenantId = tenantId,
        PlanId = planId,
        CurrentPeriodStart = now,
        CurrentPeriodEnd = now.AddMonths(months),
        GraceDays = 7,
        UpdatedAt = now,
    };

    private static User NewUser(string username, string firstName, string lastName, UserRoleEnum role, Guid tenantId)
    {
        var id = Guid.NewGuid();
        return new User
        {
            Id = id,
            Username = username,
            PasswordHash = hash,
            FirstName = firstName,
            LastName = lastName,
            IsActive = true,
            RoleId = (int)role,
            CreatedAt = now,
            CreatedBy = id,
            TenantId = tenantId,
        };
    }

    private static string? Fill(string? current, string value, ref bool changed)
    {
        if (!string.IsNullOrWhiteSpace(current))
        {
            return current;
        }

        changed = true;
        return value;
    }

    private static async Task<Dictionary<string, int>> EnsureCategoriesAsync(WTFDbContext db, Guid tenantId)
    {
        var result = new Dictionary<string, int>();
        var nextId = (await db.ProductCategories.IgnoreQueryFilters().MaxAsync(c => (int?)c.Id) ?? 0) + 1;
        foreach (var (name, sort) in new[] { ("Drink", 1), ("Food", 2), ("Dessert", 3), ("Other", 4) })
        {
            var category = await db.ProductCategories.FirstOrDefaultAsync(c => c.Name == name);
            if (category is null)
            {
                category = new ProductCategory { Id = nextId++, Name = name, SortOrder = sort, IsActive = true, CreatedAt = now, TenantId = tenantId };
                db.ProductCategories.Add(category);
                added.Add($"category {name}");
            }

            result[name] = category.Id;
        }

        return result;
    }

    private static async Task<int> EnsureSubCategoryAsync(WTFDbContext db, Guid tenantId, string name, int categoryId)
    {
        var sub = await db.ProductSubCategories.FirstOrDefaultAsync(s => s.Name == name);
        if (sub is null)
        {
            var nextId = (await db.ProductSubCategories.IgnoreQueryFilters().MaxAsync(s => (int?)s.Id) ?? 0) + 1;
            sub = new ProductSubCategory { Id = nextId, Name = name, SortOrder = nextId, IsActive = true, CategoryId = categoryId, CreatedAt = now, TenantId = tenantId };
            db.ProductSubCategories.Add(sub);
            await db.SaveChangesAsync();
            added.Add($"subcategory {name}");
        }

        return sub.Id;
    }

    private static async Task<Dictionary<string, int>> EnsureAddOnTypesAsync(WTFDbContext db, Guid tenantId)
    {
        var result = new Dictionary<string, int>();
        var nextId = (await db.AddOnTypes.IgnoreQueryFilters().MaxAsync(t => (int?)t.Id) ?? 0) + 1;
        var types = new (string Name, string? Key, bool Required, int Max, int Sort)[]
        {
            ("Size", "size", true, 1, 1),
            ("Temperature", null, true, 1, 0),
            ("Flavor", null, false, 1, 2),
            ("Topping", null, false, 3, 4),
            ("Extra", "extra", false, 3, 5),
        };
        foreach (var (name, key, required, max, sort) in types)
        {
            var type = await db.AddOnTypes.FirstOrDefaultAsync(t => t.Name == name);
            if (type is null)
            {
                type = new AddOnType
                {
                    Id = nextId++,
                    Name = name,
                    SystemKey = key,
                    IsRequired = required,
                    MinSelect = required ? 1 : 0,
                    MaxSelect = max,
                    SortOrder = sort,
                    IsActive = true,
                    CreatedAt = now,
                    TenantId = tenantId,
                };
                db.AddOnTypes.Add(type);
                added.Add($"add-on type {name}");
            }

            result[name] = type.Id;
        }

        return result;
    }

    private static async Task EnsureWasteReasonsAsync(WTFDbContext db, Guid tenantId)
    {
        var reasons = new (string Name, bool RequiresNote, int SortOrder, bool IsSystem)[]
        {
            ("Expired or spoiled", false, 10, false),
            ("Spilled or dropped", false, 20, false),
            ("Wrong order or remade", false, 30, false),
            ("Quality failed", false, 40, false),
            ("Staff meal", false, 50, false),
            ("Sample or tasting", false, 60, false),
            ("Breakage", false, 70, false),
            ("Other", true, 1000, true),
        };
        foreach (var (name, requiresNote, sortOrder, isSystem) in reasons)
        {
            if (!await db.WasteReasons.AnyAsync(r => r.Name == name))
            {
                db.WasteReasons.Add(new WasteReason { Name = name, RequiresNote = requiresNote, SortOrder = sortOrder, IsSystem = isSystem, IsActive = true, CreatedAt = now, TenantId = tenantId });
                added.Add($"waste reason {name}");
            }
        }
    }

    private static async Task EnsureRefundReasonsAsync(WTFDbContext db, Guid tenantId)
    {
        foreach (var reason in RefundRules.DefaultReasons)
        {
            if (!await db.RefundReasons.IgnoreQueryFilters().AnyAsync(r => r.TenantId == tenantId && r.Name == reason.Name))
            {
                db.RefundReasons.Add(new RefundReason
                {
                    Name = reason.Name,
                    RequiresNote = reason.RequiresNote,
                    AppliesTo = reason.AppliesTo,
                    SortOrder = reason.SortOrder,
                    IsSystem = reason.IsSystem,
                    IsActive = true,
                    CreatedAt = now,
                    TenantId = tenantId,
                });
                added.Add($"refund reason {reason.Name}");
            }
        }
    }

    private static async Task<Product> EnsureProductAsync(WTFDbContext db, Guid tenantId, Guid createdBy, string code, string name, decimal price, int categoryId, int? subCategoryId, bool seniorPwd, bool isAddOn)
    {
        var product = await db.Products.FirstOrDefaultAsync(p => p.Code == code);
        if (product is null)
        {
            product = new Product
            {
                Id = Guid.NewGuid(),
                Code = code,
                Name = name,
                Price = price,
                CategoryId = categoryId,
                SubCategoryId = subCategoryId,
                IsAddOn = isAddOn,
                IsActive = true,
                IsSeniorPwdEligible = seniorPwd,
                CreatedAt = now,
                CreatedBy = createdBy,
                TenantId = tenantId,
            };
            db.Products.Add(product);
            added.Add(isAddOn ? $"add-on {name}" : $"product {name}");
        }

        return product;
    }

    private static async Task<Supplier> EnsureSupplierAsync(WTFDbContext db, Guid tenantId, Guid createdBy, string name, string contact, string phone, int leadDays)
    {
        var supplier = await db.Suppliers.FirstOrDefaultAsync(s => s.Name == name);
        if (supplier is null)
        {
            supplier = new Supplier
            {
                Id = Guid.NewGuid(),
                Name = name,
                ContactName = contact,
                Phone = phone,
                LeadTimeDays = leadDays,
                PaymentTerms = "Cash on delivery",
                IsActive = true,
                CreatedAt = now,
                CreatedBy = createdBy,
                TenantId = tenantId,
            };
            db.Suppliers.Add(supplier);
            added.Add($"supplier {name}");
        }

        return supplier;
    }

    private static async Task EnsurePromotionAsync(WTFDbContext db, string name, int typeId, Guid createdBy, Action<Promotion> addDetails)
    {
        if (await db.Promotions.AnyAsync(p => p.Name == name))
        {
            return;
        }

        var promotion = new Promotion
        {
            Id = Guid.NewGuid(),
            Name = name,
            TypeId = typeId,
            IsActive = true,
            StartDate = now.Date.AddDays(-7),
            EndDate = now.Date.AddDays(60),
            CreatedAt = now,
            CreatedBy = createdBy,
            TenantId = shopId,
        };
        db.Promotions.Add(promotion);
        await db.SaveChangesAsync();
        addDetails(promotion);
        added.Add($"promotion {name}");
    }

    private static decimal MainQuantity(WTFDbContext db, Item item, Guid tenantId)
    {
        var main = db.Branches.IgnoreQueryFilters().Where(b => b.TenantId == tenantId && b.IsMain).Select(b => b.Id).First();
        return db.ItemBranchStocks.Local.Where(s => s.ItemId == item.Id && s.BranchId == main).Select(s => s.CurrentQuantity).FirstOrDefault();
    }

    // One stock change: moves the item's quantity and writes the matching history row
    private static StockMovement Move(WTFDbContext db, Item item, string type, decimal delta, Guid userId, Guid tenantId, string? referenceType, Guid? referenceId, string notes, decimal? unitCost, Guid? branchId = null)
    {
        var branch = branchId ?? db.Branches.IgnoreQueryFilters().Where(b => b.TenantId == tenantId && b.IsMain).Select(b => b.Id).First();
        var stock = db.ItemBranchStocks.Local.FirstOrDefault(s => s.ItemId == item.Id && s.BranchId == branch)
            ?? db.ItemBranchStocks.IgnoreQueryFilters().FirstOrDefault(s => s.ItemId == item.Id && s.BranchId == branch);
        if (stock is null)
        {
            stock = new ItemBranchStock { Id = Guid.NewGuid(), TenantId = tenantId, ItemId = item.Id, BranchId = branch, CurrentQuantity = 0m, UpdatedAt = DateTime.UtcNow };
            db.ItemBranchStocks.Add(stock);
        }

        var before = stock.CurrentQuantity;
        stock.CurrentQuantity = before + delta;
        stock.UpdatedAt = DateTime.UtcNow;
        item.CurrentQuantity += delta;
        var movement = new StockMovement
        {
            Id = Guid.NewGuid(),
            ItemId = item.Id,
            BranchId = branch,
            MovementType = type,
            QuantityDelta = delta,
            QuantityBefore = before,
            QuantityAfter = stock.CurrentQuantity,
            UnitCost = unitCost,
            ReferenceType = referenceType,
            ReferenceId = referenceId,
            Notes = notes,
            CreatedAt = DateTime.UtcNow,
            CreatedBy = userId,
            TenantId = tenantId,
        };
        db.StockMovements.Add(movement);
        return movement;
    }

    private static Order AddOrder(WTFDbContext db, OrderSpec spec, Dictionary<string, Product> products, Dictionary<string, Product> addOns, Dictionary<string, Customer> customers, User creator, Guid tenantId, DateTime now, bool vatRegistered, BranchPricing? pricing = null, IReadOnlyDictionary<string, RefundReason>? refundReasons = null, User? voider = null, User? approver = null)
    {
        // A sale is priced the way its branch prices things: the branch the spec names, else the one its cashier works in
        var orderBranchId = spec.BranchCode is not null && pricing is not null && pricing.BranchIds.TryGetValue(spec.BranchCode, out var specBranchId) ? specBranchId : creator.DefaultBranchId;
        var branchPrices = orderBranchId is { } branchKey && pricing is not null && pricing.Prices.TryGetValue(branchKey, out var found) ? found : [];
        decimal PriceIn(Product p) => branchPrices.GetValueOrDefault(p.Id, p.Price);

        var orderId = Guid.NewGuid();
        var createdAt = now.AddHours(spec.HoursAgo).AddMinutes(spec.MinutesAgo);
        var customer = spec.Customer is null ? null : customers[spec.Customer];
        var sortOrder = 0;
        var gross = 0m;
        var seniorDiscount = 0m;
        var seniorRows = new List<(OrderItem Item, SeniorPwdAmounts Amounts)>();

        foreach (var line in spec.Lines)
        {
            var product = products[line.Product];
            var unitPrice = line.PromoPrice ?? PriceIn(product);
            var lineId = Guid.NewGuid();
            var lineItem = new OrderItem
            {
                Id = lineId,
                OrderId = orderId,
                ProductId = product.Id,
                Quantity = line.Quantity,
                Price = unitPrice,
                OriginalPrice = line.PromoPrice is null ? null : PriceIn(product),
                PromoLabel = line.PromoLabel,
                SortOrder = sortOrder++,
                TenantId = tenantId,
            };
            db.OrderItems.Add(lineItem);

            var addOnTotal = 0m;
            foreach (var addOnName in line.AddOns)
            {
                var addOn = addOns[addOnName];
                db.OrderItems.Add(new OrderItem
                {
                    Id = Guid.NewGuid(),
                    OrderId = orderId,
                    ProductId = addOn.Id,
                    Quantity = 1,
                    Price = PriceIn(addOn),
                    ParentOrderItemId = lineId,
                    SortOrder = sortOrder++,
                    TenantId = tenantId,
                });
                addOnTotal += PriceIn(addOn);
            }

            gross += (unitPrice + addOnTotal) * line.Quantity;
            if (spec.Senior is not null && product.IsSeniorPwdEligible)
            {
                var amounts = SeniorPwdRules.ForLine(unitPrice, addOnTotal, line.Quantity, vatRegistered);
                seniorRows.Add((lineItem, amounts));
                seniorDiscount += amounts.Discount;
            }
        }

        var net = gross - seniorDiscount;
        var paid = spec.Payment is not null && spec.Status is OrderStatusEnum.Completed or OrderStatusEnum.Refunded;

        if (spec.Senior is { } kind && seniorRows.Count > 0)
        {
            var discountId = Guid.NewGuid();
            db.OrderSeniorPwdDiscounts.Add(new OrderSeniorPwdDiscount
            {
                Id = discountId,
                OrderId = orderId,
                Type = (byte)kind,
                IdNumber = kind == SeniorPwdKind.Senior ? "SC-0001234" : "PWD-0005678",
                CustomerName = kind == SeniorPwdKind.Senior ? "Remedios Navarro" : "Elena Villanueva",
                CoveredAmount = seniorRows.Sum(r => r.Amounts.Covered),
                VatExemptAmount = seniorRows.Sum(r => r.Amounts.VatExempt),
                DiscountAmount = seniorDiscount,
                RecordedBy = creator.Id,
                CreatedAt = createdAt,
                TenantId = tenantId,
            });
            foreach (var (item, amounts) in seniorRows)
            {
                item.SeniorPwdDiscountId = discountId;
                item.SeniorPwdVatExempt = amounts.VatExempt;
                item.SeniorPwdDiscount = amounts.Discount;
            }
        }

        var received = paid && spec.Payment == PaymentMethodEnum.Cash ? Math.Ceiling((net + (spec.Tips ?? 0m)) / 100m) * 100m : (decimal?)null;
        var held = spec.Held;
        var order = new Order
        {
            Id = orderId,
            CustomerId = customer?.Id,
            CreatedAt = createdAt,
            CreatedBy = creator.Id,
            StatusId = (int)spec.Status,
            PaymentMethodId = paid ? (int?)spec.Payment : null,
            AmountReceived = paid ? (received ?? net + (spec.Tips ?? 0m)) : null,
            ChangeAmount = received is null ? null : received - net - (spec.Tips ?? 0m),
            Tips = spec.Tips,
            Note = spec.Note,
            SpecialInstructions = spec.Instructions,
            Source = (byte)(spec.FromLink ? OrderSourceEnum.CustomerLink : OrderSourceEnum.Pos),
            FulfillmentType = spec.FromLink ? (byte)FulfillmentTypeEnum.Delivery : null,
            DeliveryAddress = spec.FromLink ? customer?.Address : null,
            ContactNumber = spec.FromLink ? customer?.ContactNumber : null,
            CustomerAddress = customer?.Address,
            AcceptedAt = paid || (spec.FromLink && spec.Status == OrderStatusEnum.Pending) ? createdAt : null,
            ReadyAt = spec.Kitchen is { } kitchenReady
                ? kitchenReady.ReadyMinutesAfter is { } ready ? createdAt.AddMinutes(ready) : null
                : paid ? createdAt.AddMinutes(8) : null,
            KitchenStatus = spec.Kitchen is { } kitchen ? (byte)kitchen.State : null,
            KitchenStartedAt = spec.Kitchen?.StartedMinutesAfter is { } started ? createdAt.AddMinutes(started) : null,
            KitchenServedAt = spec.Kitchen?.ServedMinutesAfter is { } served ? createdAt.AddMinutes(served) : null,
            KitchenUpdatedBy = spec.Kitchen is null ? null : creator.Id,
            KitchenChangedAt = spec.Kitchen?.ChangeNote is null ? null : createdAt.AddMinutes(3),
            KitchenChangeNote = spec.Kitchen?.ChangeNote,
            KitchenChangeKind = spec.Kitchen?.ChangeKind is { } kind2 ? (byte)kind2 : null,
            OfflineLocalId = held?.LocalId,
            QuotedTotal = held is null ? null : net - held.QuotedLess,
            CatalogSyncedAt = held is null ? null : createdAt.AddHours(-3),
            ReviewReasons = held is null ? null : string.Join("\n", held.Reasons.Where(r => r.Severity == ReviewSeverityEnum.Hold).Select(r => r.Text)),
            TenantId = tenantId,
            BranchId = orderBranchId ?? Guid.Empty,
        };
        db.Orders.Add(order);

        if (spec.RefundReason is { } reasonName && refundReasons is not null && (spec.Status == OrderStatusEnum.Cancelled || spec.Status == OrderStatusEnum.Refunded))
        {
            var reason = refundReasons[reasonName];
            var voidedAt = createdAt.AddMinutes(25);
            var refunded = spec.Status == OrderStatusEnum.Refunded;
            Guid? voidRequestId = spec.ApprovedBy == "request" ? Guid.NewGuid() : null;
            db.OrderRefunds.Add(new OrderRefund
            {
                Id = Guid.NewGuid(),
                OrderId = orderId,
                Kind = refunded ? RefundRules.KindRefunded : RefundRules.KindCancelled,
                ReasonId = reason.Id,
                ReasonName = reason.Name,
                Note = spec.Note,
                Amount = RefundRules.AmountToGiveBack(net),
                TipsAmount = RefundRules.TipsToGiveBack(spec.Tips),
                PaymentMethodId = order.PaymentMethodId,
                RequestedBy = (voider ?? creator).Id,
                RequestedAt = voidedAt,
                ApprovedBy = approver?.Id,
                ApprovedAt = approver is null ? null : voidedAt.AddMinutes(spec.ApprovedBy == "request" ? 6 : 1),
                ApprovalMode = approver is null ? (byte)0 : spec.ApprovedBy == "request" ? VoidApprovalRules.ApprovalRemote : VoidApprovalRules.ApprovalOnTheSpot,
                VoidRequestId = voidRequestId,
                CreatedAt = voidedAt,
                TenantId = tenantId,
                BranchId = order.BranchId,
            });

            if (voidRequestId is not null)
            {
                db.VoidRequests.Add(new VoidRequest
                {
                    Id = voidRequestId.Value,
                    OrderId = orderId,
                    Kind = refunded ? RefundRules.KindRefunded : RefundRules.KindCancelled,
                    ReasonId = reason.Id,
                    ReasonName = reason.Name,
                    Note = spec.Note,
                    OrderTotal = net,
                    OrderUpdatedAt = voidedAt.AddMinutes(6),
                    Status = VoidApprovalRules.StatusApproved,
                    RequestedBy = (voider ?? creator).Id,
                    RequestedAt = voidedAt,
                    DecidedBy = approver!.Id,
                    DecidedAt = voidedAt.AddMinutes(6),
                    ExpiresAt = voidedAt.AddMinutes(VoidApprovalRules.DefaultExpiryMinutes),
                    TenantId = tenantId,
                    BranchId = order.BranchId,
                });
            }
            order.UpdatedAt = voidedAt;
            order.UpdatedBy = (voider ?? creator).Id;
        }

        if (held is not null)
        {
            for (var i = 0; i < held.Reasons.Length; i++)
            {
                var reason = held.Reasons[i];
                db.OrderReviewReasons.Add(new OrderReviewReason
                {
                    Id = Guid.NewGuid(),
                    OrderId = orderId,
                    SortOrder = i,
                    LineIndex = reason.LineIndex,
                    Code = reason.Code,
                    Severity = (byte)reason.Severity,
                    ExpectedValue = reason.Expected,
                    QuotedValue = reason.Quoted,
                    Text = reason.Text,
                    TenantId = tenantId,
                });
            }
        }

        return order;
    }
}
