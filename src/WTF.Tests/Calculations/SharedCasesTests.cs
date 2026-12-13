using System.Security.Cryptography;
using System.Text.Json;
using System.Text;
using WTF.Api.Features.Subscriptions;
using WTF.Calculations.Inventory;
using WTF.Calculations.Kitchen;
using WTF.Calculations.Onboarding;
using WTF.Calculations.Orders;
using WTF.Calculations.Sales;
using WTF.Calculations.Security;
using WTF.Calculations.Subscriptions;
using WTF.Domain.Entities;

namespace WTF.Tests.Calculations;

// Runs the sample orders and discounts in calculation-cases.json through the API calculators. The Angular specs in
// shared/calculations run the same file through their own calculators, so the POS and the API cannot quietly
// disagree: a rule changed on one side without the other fails one of the two test runs.
public class SharedCasesTests
{
    private static readonly IReadOnlyDictionary<(Guid ProductId, Guid AddOnId), decimal> NoOverrides =
        new Dictionary<(Guid ProductId, Guid AddOnId), decimal>();

    private sealed record AddOnCase(decimal Price, int Quantity);

    private sealed record LineCase(int Quantity, decimal Price, List<AddOnCase> AddOns);

    private sealed record BundleCase(decimal UnitPrice, int Quantity, List<LineCase> Items);

    private sealed record OrderCase(
        string Name, List<LineCase> Lines, List<BundleCase> Bundles, decimal ExpectedTotal, List<decimal>? ExpectedLineTotals);

    private sealed record DiscountCase(string Name, decimal BasePrice, decimal? FixedPrice, decimal? PercentOff, decimal? Expected);

    private sealed record LabelCase(string Name, decimal? FixedPrice, decimal? PercentOff, decimal? BasePrice, decimal? AddOnsPerUnit, string? Expected);

    private sealed record IdQuantity(string Id, int Quantity);

    private sealed record RuleCase(decimal? FixedPrice, decimal? PercentOff, List<IdQuantity> RequiredAddOns, int? Remaining = null, int? MaxPerOrder = null);

    private sealed record ExpectedDiscount(decimal Price, string? Label, int? DiscountedQuantity = null);

    private sealed record BestDiscountCase(
        string Name, decimal BasePrice, List<IdQuantity> CartAddOns, List<RuleCase> Rules, ExpectedDiscount? Expected, int? Quantity = null);

    private sealed record KitchenPartCase(double? Average, int Count);

    private sealed record KitchenCombineCase(string Name, List<KitchenPartCase> Parts, double? Expected);

    private sealed record OnboardingFactsCase(
        bool ShopDetailsFilled, int ActiveProductCount, int StaffCount, int CompletedOrderCount, bool HasLogo, bool PlanAllowsBranches,
        int BranchCount, List<string> SkippedSteps);

    private sealed record OnboardingProgressCase(
        string Name, OnboardingFactsCase Facts, int ExpectedPercent, bool ExpectedComplete, Dictionary<string, string> ExpectedStates);

    private sealed record PasswordRulesCase(string Name, string Password, string Username, string ShopName, List<string> Expected);

    private sealed record OnboardingStuckCase(string Name, DateTime CreatedAt, DateTime? FirstOrderAt, DateTime Now, bool Expected);

    private sealed record KitchenOverTargetCase(string Name, int Over, int Known, decimal Expected);

    private sealed record AverageCase(string Name, decimal Amount, int Count, decimal Expected);

    private sealed record PercentCase(string Name, decimal Part, decimal Total, decimal Expected);

    private sealed record OrderLabelCase(string Name, int OrderNumber, string? BranchCode, bool ShowBranch, string Expected);

    private sealed record BranchItemCostCase(string Name, decimal? BranchCost, decimal? AverageCost, decimal? CostPrice, decimal? Expected);

    private sealed record BranchLevelCase(string Name, decimal? BranchLevel, decimal? ShopLevel, decimal? Expected);

    private sealed record StockedBranchCase(string Code, decimal Quantity);

    private sealed record StockedAtCheckCase(
        string Name, List<StockedBranchCase> Branches, List<string> StockedCodes, string Expected, string? BlockingCode = null, decimal BlockingQuantity = 0m);

    private sealed record StockedParBranchCase(bool IsStocked, decimal? BranchPar);

    private sealed record StockedParTotalCase(string Name, decimal? ShopPar, List<StockedParBranchCase> Branches, decimal Expected);

    private sealed record StockedAtSummaryCase(string Name, List<string> Codes, int BranchCount, string Expected);

    private sealed record ScheduleCase(string Name, byte? DaysOfWeek, string? StartTime, string? EndTime, string Local, bool Expected);

    private sealed record ReceiptLineCase(
        string Name, decimal Packs, decimal UnitsPerPack, decimal? PackPrice, decimal ExpectedQuantity, decimal? ExpectedUnitCost, decimal? ExpectedLineTotal);

    private sealed record InvoiceDifferenceCase(string Name, decimal? InvoiceTotal, List<decimal?> LineTotals, decimal? Expected);

    private sealed record AdjustmentCase(string Name, decimal Shown, decimal Counted, decimal Expected);

    private sealed record AddOnSelectionCase(string Name, string TypeName, bool IsRequired, int MinSelect, int MaxSelect, int Selected, string? ExpectedError, string ExpectedLabel);

    private sealed record SalesCoveredCase(string Name, decimal Balance, decimal PerSale, int Expected);

    private sealed record CashCase(string Name, decimal Total, decimal? Tips, decimal Received, decimal ExpectedDue, decimal ExpectedChange);

    private sealed record ShortfallBalanceCase(string ItemId, decimal Balance);

    private sealed record ShortfallLinkCase(string ProductId, string ItemId, decimal PerSale, string? ReplacesItemId = null);

    private sealed record ShortfallAddOnCase(string ProductId, int Quantity);

    private sealed record ShortfallLineCase(string ProductId, int Quantity, List<ShortfallAddOnCase> AddOns);

    private sealed record ShortfallSizeAmountCase(string ProductId, string SizeProductId, string ItemId, decimal Quantity);

    private sealed record ShortfallExpectedCase(string ItemId, decimal Needed, decimal Balance, decimal Short);

    private sealed record StockShortfallCase(
        string Name,
        List<ShortfallBalanceCase> Balances,
        List<ShortfallLinkCase> Links,
        List<ShortfallLineCase> Lines,
        List<ShortfallExpectedCase> Expected,
        List<ShortfallSizeAmountCase>? SizeAmounts = null);

    private sealed record Cases(
        List<OrderCase> OrderTotals,
        List<DiscountCase> DiscountedUnitPrice,
        List<LabelCase> PromoLabels,
        List<BestDiscountCase> BestDiscount,
        List<AverageCase> Average,
        List<PercentCase> PercentOfTotal,
        List<OrderLabelCase> OrderLabels,
        List<BranchItemCostCase> BranchItemCost,
        List<BranchLevelCase> BranchLevel,
        List<CashCase> CashPayment,
        List<ScheduleCase> ScheduleOpen,
        List<AdjustmentCase> StockAdjustment,
        List<SalesCoveredCase> SalesCovered,
        List<StockShortfallCase> StockShortfalls,
        List<WasteNeedsReviewCase> WasteNeedsReview,
        List<WasteBalanceAfterCase> WasteBalanceAfter,
        List<RecipeCostCase> RecipeCost,
        List<PriceForTargetMarginCase> PriceForTargetMargin,
        List<RecipePreviewCase> RecipePreview,
        List<SubscriptionWarningCase> SubscriptionWarnings,
        List<SubscriptionClockCase> SubscriptionClock,
        List<SubscriptionLeaseAgeCase> SubscriptionLeaseAge,
        List<AddOnSelectionCase> AddOnSelection,
        List<ReceiptLineCase> ReceiptLine,
        List<InvoiceDifferenceCase> InvoiceDifference,
        List<SeniorPwdRowCase> SeniorPwdRow,
        List<SeniorPwdReportNetCase> SeniorPwdReportNet,
        List<SeniorPwdReportStatusCase> SeniorPwdReportStatuses,
        List<SeniorPwdOrderCase> SeniorPwdOrders,
        List<SeniorPwdQuotedCase> SeniorPwdQuoted,
        List<SeniorPwdEligibilityCase> SeniorPwdEligibility,
        List<PlanFeatureDefinitionCase> PlanFeatureCatalog,
        List<PlanFeatureCase> PlanFeatures,
        List<PlansContainingCase> PlansContaining,
        List<KitchenCombineCase> KitchenCombine,
        List<KitchenOverTargetCase> KitchenOverTarget,
        List<StockedAtCheckCase> StockedAtCheck,
        List<StockedParTotalCase> StockedParTotal,
        List<StockedAtSummaryCase> StockedAtSummary,
        List<OnboardingProgressCase> OnboardingProgress,
        List<PasswordRulesCase> PasswordRules,
        List<OnboardingStuckCase> OnboardingStuck);

    private sealed record RecipePreviewSizeAmountCase(string SizeProductId, decimal Quantity);

    private sealed record RecipePreviewLineCase(
        string ItemId,
        decimal QuantityPerSale,
        decimal AllowancePercent,
        string? ReplacesItemId,
        decimal? UnitCost,
        List<RecipePreviewSizeAmountCase> SizeAmounts);

    private sealed record RecipePreviewOptionCase(
        string ProductId,
        string Name,
        bool IsSize,
        decimal Price,
        List<RecipePreviewLineCase> Links);

    private sealed record RecipePreviewResultLineCase(string ItemId, decimal Quantity, decimal? LineCost, string? SourceName);

    private sealed record RecipePreviewExpectedCase(
        decimal Price,
        decimal TotalCost,
        int UnknownCostCount,
        decimal Margin,
        List<string> AddOnNames,
        List<RecipePreviewResultLineCase> Lines,
        List<string> ReplacedItemNames,
        List<string> Warnings);

    private sealed record RecipePreviewCase(
        string Name,
        decimal Price,
        decimal SuppliesCost,
        List<RecipePreviewLineCase> Lines,
        List<RecipePreviewOptionCase> Options,
        Dictionary<string, int> Chosen,
        RecipePreviewExpectedCase Expected);

    private sealed record PriceForTargetMarginCase(string Name, decimal Cost, decimal TargetPercent, decimal? Expected);

    private sealed record RecipeCostLineCase(decimal QuantityPerSale, decimal AllowancePercent, decimal? UnitCost);

    private sealed record RecipeCostCase(
        string Name,
        decimal Price,
        decimal SuppliesCost,
        List<RecipeCostLineCase> Lines,
        decimal TotalCost,
        int UnknownCostCount,
        decimal Margin,
        decimal? MarginPercent);

    private sealed record SubscriptionWarningCase(string Name, DateTime PeriodEnd, int GraceDays, DateTime Now, string ExpectedLevel, int ExpectedDaysLeft);

    private sealed record SubscriptionClockCase(string Name, DateTime DeviceNow, DateTime? LatestSeen, DateTime ExpectedNow);

    private sealed record PlanFeatureDefinitionCase(string Key, string Label, string Description, string Group, List<string> Needs);

    private sealed record PlanFeatureCase(string Name, string? Text, List<string> Expected, List<string> Unknown);

    private sealed record PlanRowCase(string Name, string? Features);

    private sealed record PlansContainingCase(string Name, string Feature, List<PlanRowCase> Plans, List<string> Expected);

    private sealed record SubscriptionLeaseAgeCase(string Name, DateTime IssuedAt, DateTime Now, int MaxAgeDays, bool Expected);

    private sealed record WasteNeedsReviewCase(string Name, decimal Quantity, decimal? Limit, bool Expected);

    private sealed record WasteBalanceAfterCase(string Name, decimal Balance, decimal Quantity, decimal Expected);

    private sealed record SeniorPwdRowCase(
        string Name, decimal Covered, bool VatRegistered, decimal ExpectedVatExempt, decimal ExpectedDiscount, decimal ExpectedDue);

    private sealed record SeniorPwdLineCase(int Quantity, decimal Price, List<AddOnCase> AddOns, bool Covered);

    private sealed record SeniorPwdReportNetCase(string Name, decimal Covered, decimal VatExempt, decimal Discount, decimal ExpectedNet);

    private sealed record SeniorPwdReportStatusCase(string Name, int StatusId, bool Expected);

    private sealed record SeniorPwdRowAmountsCase(decimal Covered, decimal VatExempt, decimal Discount);

    private sealed record SeniorPwdOrderCase(
        string Name, bool VatRegistered, List<SeniorPwdLineCase> Lines, decimal ExpectedTotal, List<SeniorPwdRowAmountsCase> ExpectedRows);

    private sealed record SeniorPwdBundleCase(decimal UnitPrice, int Quantity);

    private sealed record SeniorPwdQuotedCase(
        string Name,
        bool VatRegistered,
        List<SeniorPwdLineCase> Lines,
        List<SeniorPwdBundleCase> Bundles,
        decimal RegisterTotal,
        decimal ExpectedQuotedTotal,
        decimal ExpectedCurrentReduction,
        decimal ExpectedShownReduction);

    private sealed record SeniorPwdEligibilityCase(string Name, bool ProductEligible, bool HasPromotion, bool IsBundle, bool Expected);

    private static readonly Lazy<Cases> Loaded = new(() =>
    {
        var path = Path.Combine(AppContext.BaseDirectory, "Calculations", "calculation-cases.json");
        return JsonSerializer.Deserialize<Cases>(
            File.ReadAllText(path),
            new JsonSerializerOptions { PropertyNameCaseInsensitive = true })!;
    });

    public static IEnumerable<object[]> OrderCaseNames() => Loaded.Value.OrderTotals.Select(c => new object[] { c.Name });

    public static IEnumerable<object[]> DiscountCaseNames() => Loaded.Value.DiscountedUnitPrice.Select(c => new object[] { c.Name });

    public static IEnumerable<object[]> LabelCaseNames() => Loaded.Value.PromoLabels.Select(c => new object[] { c.Name });

    public static IEnumerable<object[]> BestDiscountCaseNames() => Loaded.Value.BestDiscount.Select(c => new object[] { c.Name });

    public static IEnumerable<object[]> ScheduleCaseNames() => Loaded.Value.ScheduleOpen.Select(c => new object[] { c.Name });

    public static IEnumerable<object[]> KitchenCombineCaseNames() => Loaded.Value.KitchenCombine.Select(c => new object[] { c.Name });

    public static IEnumerable<object[]> OnboardingProgressCaseNames() => Loaded.Value.OnboardingProgress.Select(c => new object[] { c.Name });

    public static IEnumerable<object[]> PasswordRulesCaseNames() => Loaded.Value.PasswordRules.Select(c => new object[] { c.Name });

    public static IEnumerable<object[]> OnboardingStuckCaseNames() => Loaded.Value.OnboardingStuck.Select(c => new object[] { c.Name });

    public static IEnumerable<object[]> KitchenOverTargetCaseNames() => Loaded.Value.KitchenOverTarget.Select(c => new object[] { c.Name });

    public static IEnumerable<object[]> AverageCaseNames() => Loaded.Value.Average.Select(c => new object[] { c.Name });

    public static IEnumerable<object[]> PercentCaseNames() => Loaded.Value.PercentOfTotal.Select(c => new object[] { c.Name });

    public static IEnumerable<object[]> OrderLabelCaseNames() => Loaded.Value.OrderLabels.Select(c => new object[] { c.Name });

    public static IEnumerable<object[]> BranchItemCostCaseNames() => Loaded.Value.BranchItemCost.Select(c => new object[] { c.Name });

    public static IEnumerable<object[]> BranchLevelCaseNames() => Loaded.Value.BranchLevel.Select(c => new object[] { c.Name });
    public static IEnumerable<object[]> StockedAtCheckCaseNames() => Loaded.Value.StockedAtCheck.Select(c => new object[] { c.Name });

    public static IEnumerable<object[]> StockedParTotalCaseNames() => Loaded.Value.StockedParTotal.Select(c => new object[] { c.Name });

    public static IEnumerable<object[]> StockedAtSummaryCaseNames() => Loaded.Value.StockedAtSummary.Select(c => new object[] { c.Name });

    public static IEnumerable<object[]> CashCaseNames() => Loaded.Value.CashPayment.Select(c => new object[] { c.Name });

    public static IEnumerable<object[]> ReceiptLineCaseNames() => Loaded.Value.ReceiptLine.Select(c => new object[] { c.Name });

    public static IEnumerable<object[]> SeniorPwdRowCaseNames() => Loaded.Value.SeniorPwdRow.Select(c => new object[] { c.Name });

    public static IEnumerable<object[]> SeniorPwdReportNetCaseNames() => Loaded.Value.SeniorPwdReportNet.Select(c => new object[] { c.Name });

    public static IEnumerable<object[]> SeniorPwdReportStatusCaseNames() => Loaded.Value.SeniorPwdReportStatuses.Select(c => new object[] { c.Name });

    public static IEnumerable<object[]> SeniorPwdOrderCaseNames() => Loaded.Value.SeniorPwdOrders.Select(c => new object[] { c.Name });

    public static IEnumerable<object[]> SeniorPwdQuotedCaseNames() => Loaded.Value.SeniorPwdQuoted.Select(c => new object[] { c.Name });

    public static IEnumerable<object[]> SeniorPwdEligibilityCaseNames() => Loaded.Value.SeniorPwdEligibility.Select(c => new object[] { c.Name });

    public static IEnumerable<object[]> InvoiceDifferenceCaseNames() => Loaded.Value.InvoiceDifference.Select(c => new object[] { c.Name });

    public static IEnumerable<object[]> AdjustmentCaseNames() => Loaded.Value.StockAdjustment.Select(c => new object[] { c.Name });

    public static IEnumerable<object[]> AddOnSelectionCaseNames() => Loaded.Value.AddOnSelection.Select(c => new object[] { c.Name });

    public static IEnumerable<object[]> SalesCoveredCaseNames() => Loaded.Value.SalesCovered.Select(c => new object[] { c.Name });

    public static IEnumerable<object[]> StockShortfallCaseNames() => Loaded.Value.StockShortfalls.Select(c => new object[] { c.Name });

    public static IEnumerable<object[]> SubscriptionWarningCaseNames() => Loaded.Value.SubscriptionWarnings.Select(c => new object[] { c.Name });

    public static IEnumerable<object[]> PlanFeatureCaseNames() => Loaded.Value.PlanFeatures.Select(c => new object[] { c.Name });

    public static IEnumerable<object[]> PlansContainingCaseNames() => Loaded.Value.PlansContaining.Select(c => new object[] { c.Name });

    public static IEnumerable<object[]> SubscriptionClockCaseNames() => Loaded.Value.SubscriptionClock.Select(c => new object[] { c.Name });

    public static IEnumerable<object[]> SubscriptionLeaseAgeCaseNames() => Loaded.Value.SubscriptionLeaseAge.Select(c => new object[] { c.Name });

    public static IEnumerable<object[]> WasteNeedsReviewCaseNames() => Loaded.Value.WasteNeedsReview.Select(c => new object[] { c.Name });

    public static IEnumerable<object[]> WasteBalanceAfterCaseNames() => Loaded.Value.WasteBalanceAfter.Select(c => new object[] { c.Name });

    public static IEnumerable<object[]> RecipeCostCaseNames() => Loaded.Value.RecipeCost.Select(c => new object[] { c.Name });

    public static IEnumerable<object[]> PriceForTargetMarginCaseNames() => Loaded.Value.PriceForTargetMargin.Select(c => new object[] { c.Name });

    public static IEnumerable<object[]> RecipePreviewCaseNames() => Loaded.Value.RecipePreview.Select(c => new object[] { c.Name });

    private static Guid IdFor(string name) => new(MD5.HashData(Encoding.UTF8.GetBytes(name)));

    private static (OrderItem Parent, List<OrderItem> Children) BuildLine(Order order, LineCase line, Guid? bundleId = null)
    {
        var product = new Product { Id = Guid.NewGuid(), Price = line.Price };
        var parent = new OrderItem
        {
            Id = Guid.NewGuid(),
            OrderId = order.Id,
            ProductId = product.Id,
            Product = product,
            Quantity = line.Quantity,
            Price = line.Price,
            BundlePromotionId = bundleId,
        };
        order.OrderItems.Add(parent);

        var children = new List<OrderItem>();
        foreach (var addOn in line.AddOns)
        {
            var addOnProduct = new Product { Id = Guid.NewGuid(), Price = addOn.Price };
            var child = new OrderItem
            {
                Id = Guid.NewGuid(),
                OrderId = order.Id,
                ProductId = addOnProduct.Id,
                Product = addOnProduct,
                Quantity = addOn.Quantity,
                Price = addOn.Price,
                ParentOrderItemId = parent.Id,
                BundlePromotionId = bundleId,
            };
            order.OrderItems.Add(child);
            children.Add(child);
        }

        return (parent, children);
    }

    [Theory]
    [MemberData(nameof(OrderCaseNames))]
    public void OrderTotal_MatchesTheSharedCase(string name)
    {
        var orderCase = Loaded.Value.OrderTotals.Single(c => c.Name == name);
        var order = new Order { Id = Guid.NewGuid() };
        var lines = orderCase.Lines.Select(line => BuildLine(order, line)).ToList();

        foreach (var bundle in orderCase.Bundles)
        {
            var promotionId = Guid.NewGuid();
            order.OrderBundlePromotions.Add(new OrderBundlePromotion
            {
                Id = Guid.NewGuid(),
                OrderId = order.Id,
                PromotionId = promotionId,
                Quantity = bundle.Quantity,
                UnitPrice = bundle.UnitPrice,
            });
            foreach (var item in bundle.Items)
            {
                BuildLine(order, item, promotionId);
            }
        }

        OrderMetrics.ComputeOrderTotal(order, NoOverrides).ShouldBe(orderCase.ExpectedTotal);

        if (orderCase.ExpectedLineTotals is not null)
        {
            lines.Select(l => OrderMetrics.ComputeParentItemTotal(l.Parent, l.Children, NoOverrides))
                .ShouldBe(orderCase.ExpectedLineTotals);
        }
    }

    [Theory]
    [MemberData(nameof(CashCaseNames))]
    public void CashPayment_MatchesTheSharedCase(string name)
    {
        var c = Loaded.Value.CashPayment.Single(x => x.Name == name);

        CashPayment.AmountDue(c.Total, c.Tips).ShouldBe(c.ExpectedDue);
        CashPayment.Change(c.Received, c.Total, c.Tips).ShouldBe(c.ExpectedChange);
        CashPayment.ChangeToGive(c.Received, c.Total, c.Tips).ShouldBe(Math.Max(0m, c.ExpectedChange));
    }

    [Theory]
    [MemberData(nameof(AddOnSelectionCaseNames))]
    public void AddOnSelection_MatchesTheSharedCase(string name)
    {
        var c = Loaded.Value.AddOnSelection.Single(x => x.Name == name);
        var rule = new AddOnTypeRule(1, c.TypeName, c.IsRequired, c.MinSelect, c.MaxSelect);

        AddOnSelectionRules.Check(rule, c.Selected).ShouldBe(c.ExpectedError);
    }

    [Theory]
    [MemberData(nameof(SalesCoveredCaseNames))]
    public void SalesCovered_MatchesTheSharedCase(string name)
    {
        var c = Loaded.Value.SalesCovered.Single(x => x.Name == name);

        StockRules.SalesCovered(c.Balance, c.PerSale).ShouldBe(c.Expected);
    }

    [Theory]
    [MemberData(nameof(SubscriptionWarningCaseNames))]
    public void SubscriptionWarning_MatchesTheSharedCase(string name)
    {
        var c = Loaded.Value.SubscriptionWarnings.Single(x => x.Name == name);

        SubscriptionRules.WarningLevel(c.PeriodEnd, c.GraceDays, c.Now).ToString().ShouldBe(c.ExpectedLevel, StringCompareShould.IgnoreCase);
        SubscriptionRules.DaysLeft(c.PeriodEnd, c.Now).ShouldBe(c.ExpectedDaysLeft);
    }

    [Fact]
    public void PlanFeatureCatalog_MatchesTheSharedFile()
    {
        Loaded.Value.PlanFeatureCatalog.Select(f => (f.Key, f.Label, f.Description, f.Group, Needs: string.Join(",", f.Needs)))
            .ShouldBe(PlanFeatureCatalog.Entries.Select(f => (f.Key, f.Label, f.Description, f.Group, Needs: string.Join(",", f.Needs))));
    }

    [Theory]
    [MemberData(nameof(PlanFeatureCaseNames))]
    public void PlanFeatures_MatchTheSharedCase(string name)
    {
        var c = Loaded.Value.PlanFeatures.Single(x => x.Name == name);
        var words = PlanFeatures.Split(c.Text);

        PlanFeatures.Normalize(words).ShouldBe(c.Expected);
        PlanFeatures.Unknown(words).ShouldBe(c.Unknown);
        PlanFeatures.Serialize(words).ShouldBe(string.Join(",", c.Expected));
    }

    [Theory]
    [MemberData(nameof(PlansContainingCaseNames))]
    public void PlansContaining_MatchesTheSharedCase(string name)
    {
        var c = Loaded.Value.PlansContaining.Single(x => x.Name == name);

        PlanFeatures.PlansContaining(c.Feature, c.Plans.Select(p => (p.Name, p.Features))).ShouldBe(c.Expected);
    }

    [Theory]
    [MemberData(nameof(SubscriptionClockCaseNames))]
    public void SubscriptionClock_MatchesTheSharedCase(string name)
    {
        var c = Loaded.Value.SubscriptionClock.Single(x => x.Name == name);

        SubscriptionRules.EffectiveNow(c.DeviceNow, c.LatestSeen).ShouldBe(c.ExpectedNow);
    }

    [Theory]
    [MemberData(nameof(SubscriptionLeaseAgeCaseNames))]
    public void SubscriptionLeaseAge_MatchesTheSharedCase(string name)
    {
        var c = Loaded.Value.SubscriptionLeaseAge.Single(x => x.Name == name);

        SubscriptionRules.LeaseTooOld(c.IssuedAt, c.Now, c.MaxAgeDays).ShouldBe(c.Expected);
    }

    [Theory]
    [MemberData(nameof(WasteNeedsReviewCaseNames))]
    public void WasteNeedsReview_MatchesTheSharedCase(string name)
    {
        var c = Loaded.Value.WasteNeedsReview.Single(x => x.Name == name);

        WasteRules.NeedsReview(c.Quantity, c.Limit).ShouldBe(c.Expected);
    }

    [Theory]
    [MemberData(nameof(WasteBalanceAfterCaseNames))]
    public void WasteBalanceAfter_MatchesTheSharedCase(string name)
    {
        var c = Loaded.Value.WasteBalanceAfter.Single(x => x.Name == name);

        WasteRules.BalanceAfter(c.Balance, c.Quantity).ShouldBe(c.Expected);
    }

    [Theory]
    [MemberData(nameof(PriceForTargetMarginCaseNames))]
    public void PriceForTargetMargin_MatchesTheSharedCase(string name)
    {
        var c = Loaded.Value.PriceForTargetMargin.Single(x => x.Name == name);

        CostRules.PriceForTargetMargin(c.Cost, c.TargetPercent).ShouldBe(c.Expected);
    }

    [Theory]
    [MemberData(nameof(RecipeCostCaseNames))]
    public void RecipeCost_MatchesTheSharedCase(string name)
    {
        var c = Loaded.Value.RecipeCost.Single(x => x.Name == name);

        var summary = CostRules.RecipeCost(
            c.Lines.Select(l => new RecipeLine(CostRules.EffectiveQuantity(l.QuantityPerSale, l.AllowancePercent), l.UnitCost)),
            c.SuppliesCost);

        summary.TotalCost.ShouldBe(c.TotalCost);
        summary.UnknownCostCount.ShouldBe(c.UnknownCostCount);
        CostRules.Margin(c.Price, summary.TotalCost).ShouldBe(c.Margin);
        CostRules.MarginPercent(c.Price, summary.TotalCost).ShouldBe(c.MarginPercent);
    }

    [Theory]
    [MemberData(nameof(RecipePreviewCaseNames))]
    public void RecipePreview_MatchesTheSharedCase(string name)
    {
        var c = Loaded.Value.RecipePreview.Single(x => x.Name == name);
        var drinkId = IdFor("drink");
        var parent = new StockLine(Guid.NewGuid(), null, drinkId, 1);
        var chosen = c.Options.Where(option => c.Chosen.GetValueOrDefault(option.ProductId) > 0).ToList();
        var stockLines = new List<StockLine> { parent };
        stockLines.AddRange(chosen.Select(option => new StockLine(Guid.NewGuid(), parent.LineId, IdFor(option.ProductId), c.Chosen[option.ProductId])));

        var links = c.Lines
            .Select(line => new StockLink(
                drinkId, IdFor(line.ItemId), CostRules.EffectiveQuantity(line.QuantityPerSale, line.AllowancePercent),
                line.ReplacesItemId is null ? null : IdFor(line.ReplacesItemId)))
            .Concat(chosen.SelectMany(option => option.Links.Select(link => new StockLink(
                IdFor(option.ProductId), IdFor(link.ItemId), CostRules.EffectiveQuantity(link.QuantityPerSale, link.AllowancePercent),
                link.ReplacesItemId is null ? null : IdFor(link.ReplacesItemId)))))
            .ToList();
        var sizeAmounts = c.Lines
            .SelectMany(line => line.SizeAmounts.Select(amount => new StockSizeAmount(drinkId, IdFor(amount.SizeProductId), IdFor(line.ItemId), amount.Quantity)))
            .ToList();

        var unitCostByItem = c.Lines.Select(line => (line.ItemId, line.UnitCost))
            .Concat(chosen.SelectMany(option => option.Links.Select(link => (link.ItemId, link.UnitCost))))
            .GroupBy(entry => IdFor(entry.ItemId))
            .ToDictionary(group => group.Key, group => group.First().UnitCost);
        var nameById = unitCostByItem.Keys.ToDictionary(id => id, id => c.Lines.Select(l => l.ItemId)
            .Concat(chosen.SelectMany(o => o.Links.Select(l => l.ItemId))).First(itemName => IdFor(itemName) == id));
        var sourceNames = chosen.ToDictionary(option => IdFor(option.ProductId), option => option.Name);

        var required = StockRules.Requirements(stockLines, links, sizeAmounts);
        var costLines = new List<(string ItemId, decimal Quantity, decimal? UnitCost, string? SourceName)>();
        var replaced = new List<string>();
        foreach (var requirement in required)
        {
            var itemName = nameById[requirement.ItemId];
            if (requirement.Quantity <= 0m)
            {
                replaced.Add(itemName);
                continue;
            }

            costLines.Add((itemName, requirement.Quantity, unitCostByItem[requirement.ItemId], requirement.ProductId == drinkId ? null : sourceNames[requirement.ProductId]));
        }

        costLines = costLines
            .OrderBy(line => line.SourceName is not null)
            .ThenBy(line => line.SourceName, StringComparer.OrdinalIgnoreCase)
            .ThenBy(line => line.ItemId, StringComparer.OrdinalIgnoreCase)
            .ToList();
        var summary = CostRules.RecipeCost(costLines.Select(line => new RecipeLine(line.Quantity, line.UnitCost)), c.SuppliesCost);
        var price = c.Price + chosen.Sum(option => option.Price * c.Chosen[option.ProductId]);

        price.ShouldBe(c.Expected.Price);
        summary.TotalCost.ShouldBe(c.Expected.TotalCost);
        summary.UnknownCostCount.ShouldBe(c.Expected.UnknownCostCount);
        CostRules.Margin(price, summary.TotalCost).ShouldBe(c.Expected.Margin);
        costLines
            .Select(line => new RecipePreviewResultLineCase(
                line.ItemId, line.Quantity, line.UnitCost.HasValue ? CostRules.LineCost(line.Quantity, line.UnitCost.Value) : null, line.SourceName))
            .ShouldBe(c.Expected.Lines);
        replaced.Distinct().OrderBy(itemName => itemName).ToList().ShouldBe(c.Expected.ReplacedItemNames);
    }

    [Theory]
    [MemberData(nameof(StockShortfallCaseNames))]
    public void StockShortfalls_MatchTheSharedCase(string name)
    {
        var c = Loaded.Value.StockShortfalls.Single(x => x.Name == name);
        var lines = new List<StockLine>();
        foreach (var line in c.Lines)
        {
            var lineId = Guid.NewGuid();
            lines.Add(new StockLine(lineId, null, IdFor(line.ProductId), line.Quantity));
            lines.AddRange(line.AddOns.Select(addOn => new StockLine(
                Guid.NewGuid(),
                lineId,
                IdFor(addOn.ProductId),
                addOn.Quantity)));
        }

        var links = c.Links.Select(link => new StockLink(
            IdFor(link.ProductId),
            IdFor(link.ItemId),
            link.PerSale,
            link.ReplacesItemId is null ? null : IdFor(link.ReplacesItemId))).ToList();
        var balances = c.Balances.ToDictionary(balance => IdFor(balance.ItemId), balance => balance.Balance);

        var result = StockRules.Shortfalls(
            lines,
            links,
            balances,
            c.SizeAmounts?.Select(a => new StockSizeAmount(IdFor(a.ProductId), IdFor(a.SizeProductId), IdFor(a.ItemId), a.Quantity)).ToList());

        result.Select(r => (r.ItemId, r.Needed, r.Balance, r.Short))
            .ShouldBe(c.Expected.Select(e => (IdFor(e.ItemId), e.Needed, e.Balance, e.Short)).ToList());
    }

    [Theory]
    [MemberData(nameof(ReceiptLineCaseNames))]
    public void ReceiptLine_MatchesTheSharedCase(string name)
    {
        var c = Loaded.Value.ReceiptLine.Single(x => x.Name == name);

        PurchasingRules.UnitsFromPacks(c.Packs, c.UnitsPerPack).ShouldBe(c.ExpectedQuantity);
        PurchasingRules.UnitCost(c.PackPrice, c.UnitsPerPack).ShouldBe(c.ExpectedUnitCost);
        PurchasingRules.LineTotal(c.Packs, c.PackPrice).ShouldBe(c.ExpectedLineTotal);
    }

    [Theory]
    [MemberData(nameof(InvoiceDifferenceCaseNames))]
    public void InvoiceDifference_MatchesTheSharedCase(string name)
    {
        var c = Loaded.Value.InvoiceDifference.Single(x => x.Name == name);

        PurchasingRules.InvoiceDifference(c.InvoiceTotal, c.LineTotals).ShouldBe(c.Expected);
    }

    [Theory]
    [MemberData(nameof(AdjustmentCaseNames))]
    public void StockAdjustment_MatchesTheSharedCase(string name)
    {
        var c = Loaded.Value.StockAdjustment.Single(x => x.Name == name);

        StockRules.AdjustmentDelta(c.Shown, c.Counted).ShouldBe(c.Expected);
    }

    [Theory]
    [MemberData(nameof(KitchenCombineCaseNames))]
    public void KitchenCombine_MatchesTheSharedCase(string name)
    {
        var c = Loaded.Value.KitchenCombine.Single(x => x.Name == name);

        var result = KitchenSpeedRules.CombineAverages(c.Parts.Select(p => new AverageWithCount(p.Average, p.Count)));

        if (c.Expected is null)
        {
            result.ShouldBeNull();
        }
        else
        {
            result.ShouldNotBeNull().ShouldBe(c.Expected.Value, 0.0001);
        }
    }

    [Theory]
    [MemberData(nameof(KitchenOverTargetCaseNames))]
    public void KitchenOverTarget_MatchesTheSharedCase(string name)
    {
        var c = Loaded.Value.KitchenOverTarget.Single(x => x.Name == name);

        KitchenSpeedRules.OverTargetPercent(c.Over, c.Known).ShouldBe(c.Expected);
    }

    [Theory]
    [MemberData(nameof(AverageCaseNames))]
    public void Average_MatchesTheSharedCase(string name)
    {
        var c = Loaded.Value.Average.Single(x => x.Name == name);

        Math.Round(SalesRules.Average(c.Amount, c.Count), 4).ShouldBe(c.Expected);
    }

    [Theory]
    [MemberData(nameof(PercentCaseNames))]
    public void PercentOfTotal_MatchesTheSharedCase(string name)
    {
        var c = Loaded.Value.PercentOfTotal.Single(x => x.Name == name);

        Math.Round(SalesRules.PercentOfTotal(c.Part, c.Total), 4).ShouldBe(c.Expected);
    }

    [Theory]
    [MemberData(nameof(OrderLabelCaseNames))]
    public void OrderLabel_MatchesTheSharedCase(string name)
    {
        var c = Loaded.Value.OrderLabels.Single(x => x.Name == name);

        OrderLabels.Number(c.OrderNumber, c.BranchCode, c.ShowBranch).ShouldBe(c.Expected);
    }

    [Theory]
    [MemberData(nameof(BranchItemCostCaseNames))]
    public void BranchItemCost_MatchesTheSharedCase(string name)
    {
        var c = Loaded.Value.BranchItemCost.Single(x => x.Name == name);

        CostRules.BranchMovementCost(c.BranchCost, c.AverageCost, c.CostPrice).ShouldBe(c.Expected);
    }

    [Theory]
    [MemberData(nameof(BranchLevelCaseNames))]
    public void BranchLevel_MatchesTheSharedCase(string name)
    {
        var c = Loaded.Value.BranchLevel.Single(x => x.Name == name);

        BranchStockRules.Level(c.BranchLevel, c.ShopLevel).ShouldBe(c.Expected);
    }

    [Theory]
    [MemberData(nameof(StockedAtCheckCaseNames))]
    public void StockedAtCheck_MatchesTheSharedCase(string name)
    {
        var c = Loaded.Value.StockedAtCheck.Single(x => x.Name == name);

        var verdict = StockedAtRules.Check(c.Branches.Select(b => new StockedBranchState(b.Code, true, b.Quantity)).ToList(), c.StockedCodes);

        verdict.Problem.ToString().ShouldBe(c.Expected, StringCompareShould.IgnoreCase);
        verdict.BlockingCode.ShouldBe(c.BlockingCode);
        verdict.BlockingQuantity.ShouldBe(c.BlockingQuantity);
    }

    [Theory]
    [MemberData(nameof(StockedParTotalCaseNames))]
    public void StockedParTotal_MatchesTheSharedCase(string name)
    {
        var c = Loaded.Value.StockedParTotal.Single(x => x.Name == name);

        StockedAtRules.ParTotal(c.ShopPar, c.Branches.Select(b => (b.IsStocked, b.BranchPar))).ShouldBe(c.Expected);
    }

    [Theory]
    [MemberData(nameof(StockedAtSummaryCaseNames))]
    public void StockedAtSummary_MatchesTheSharedCase(string name)
    {
        var c = Loaded.Value.StockedAtSummary.Single(x => x.Name == name);

        StockedAtRules.Summary(c.Codes, c.BranchCount).ShouldBe(c.Expected);
    }

    [Theory]
    [MemberData(nameof(DiscountCaseNames))]
    public void DiscountedUnitPrice_MatchesTheSharedCase(string name)
    {
        var c = Loaded.Value.DiscountedUnitPrice.Single(x => x.Name == name);

        PromotionPricing.CalculateDiscountedUnitPrice(c.BasePrice, c.FixedPrice, c.PercentOff).ShouldBe(c.Expected);
    }

    [Theory]
    [MemberData(nameof(LabelCaseNames))]
    public void PromoLabel_MatchesTheSharedCase(string name)
    {
        var c = Loaded.Value.PromoLabels.Single(x => x.Name == name);

        PromotionLabelFormatter.Format(c.FixedPrice, c.PercentOff, c.BasePrice, c.AddOnsPerUnit ?? 0m).ShouldBe(c.Expected);
    }

    [Theory]
    [MemberData(nameof(ScheduleCaseNames))]
    public void ScheduleOpen_MatchesTheSharedCase(string name)
    {
        var c = Loaded.Value.ScheduleOpen.Single(x => x.Name == name);

        PromotionSchedule.IsOpen(
            c.DaysOfWeek,
            c.StartTime is null ? null : TimeOnly.Parse(c.StartTime),
            c.EndTime is null ? null : TimeOnly.Parse(c.EndTime),
            DateTime.Parse(c.Local, System.Globalization.CultureInfo.InvariantCulture)).ShouldBe(c.Expected);
    }

    [Theory]
    [MemberData(nameof(BestDiscountCaseNames))]
    public void BestDiscount_MatchesTheSharedCase(string name)
    {
        var c = Loaded.Value.BestDiscount.Single(x => x.Name == name);
        var productId = Guid.NewGuid();
        // A rule with a usage limit is a promotion of its own, so the budget knows how many uses it has left.
        var promotionIds = c.Rules.Select(_ => Guid.NewGuid()).ToList();
        var rules = new Dictionary<Guid, List<PromotionPricing.DiscountedRule>>
        {
            [productId] = [.. c.Rules.Select((r, index) => new PromotionPricing.DiscountedRule(
                r.FixedPrice,
                r.PercentOff,
                [.. r.RequiredAddOns.Select(a => (IdFor(a.Id), a.Quantity))],
                promotionIds[index],
                r.MaxPerOrder))],
        };
        var remaining = c.Rules
            .Select((r, index) => (Id: promotionIds[index], r.Remaining))
            .Where(x => x.Remaining.HasValue)
            .ToDictionary(x => x.Id, x => x.Remaining!.Value);
        var perOrder = c.Rules
            .Select((r, index) => (Id: promotionIds[index], r.MaxPerOrder))
            .Where(x => x.MaxPerOrder.HasValue)
            .ToDictionary(x => x.Id, x => x.MaxPerOrder!.Value);

        var result = PromotionPricing.GetDiscountedUnitPrice(
            c.BasePrice,
            productId,
            c.CartAddOns.Select(a => (IdFor(a.Id), a.Quantity)),
            rules,
            c.Quantity ?? 1,
            new DiscountBudget(remaining, perOrder));

        if (c.Expected is null)
        {
            result.ShouldBeNull();
            return;
        }

        result.ShouldNotBeNull();
        result.Price.ShouldBe(c.Expected.Price);
        result.Label.ShouldBe(c.Expected.Label);
        result.DiscountedQuantity.ShouldBe(c.Expected.DiscountedQuantity ?? c.Quantity ?? 1);
    }

    [Theory]
    [MemberData(nameof(SeniorPwdRowCaseNames))]
    public void SeniorPwdRow_MatchesTheSharedCase(string name)
    {
        var c = Loaded.Value.SeniorPwdRow.Single(x => x.Name == name);

        var amounts = SeniorPwdRules.ForRow(c.Covered, c.VatRegistered);

        amounts.VatExempt.ShouldBe(c.ExpectedVatExempt);
        amounts.Discount.ShouldBe(c.ExpectedDiscount);
        amounts.AmountDue.ShouldBe(c.ExpectedDue);
    }

    [Theory]
    [MemberData(nameof(SeniorPwdReportNetCaseNames))]
    public void SeniorPwdReportNet_MatchesTheSharedCase(string name)
    {
        var c = Loaded.Value.SeniorPwdReportNet.Single(x => x.Name == name);

        SeniorPwdReportRules.NetAmount(c.Covered, c.VatExempt, c.Discount).ShouldBe(c.ExpectedNet);
    }

    [Theory]
    [MemberData(nameof(SeniorPwdReportStatusCaseNames))]
    public void SeniorPwdReportStatus_MatchesTheSharedCase(string name)
    {
        var c = Loaded.Value.SeniorPwdReportStatuses.Single(x => x.Name == name);

        SeniorPwdReportRules.IsCounted(c.StatusId).ShouldBe(c.Expected);
    }

    [Theory]
    [MemberData(nameof(SeniorPwdOrderCaseNames))]
    public void SeniorPwdOrder_MatchesTheSharedCase(string name)
    {
        var c = Loaded.Value.SeniorPwdOrders.Single(x => x.Name == name);
        var order = new Order { Id = Guid.NewGuid() };
        var rows = new List<SeniorPwdAmounts>();

        foreach (var line in c.Lines)
        {
            var (parent, children) = BuildLine(order, new LineCase(line.Quantity, line.Price, line.AddOns), null);
            if (!line.Covered)
            {
                continue;
            }

            var covered = OrderMetrics.ComputeParentItemTotal(parent, children, NoOverrides);
            var amounts = SeniorPwdRules.ForRow(covered, c.VatRegistered);
            parent.SeniorPwdVatExempt = amounts.VatExempt;
            parent.SeniorPwdDiscount = amounts.Discount;
            rows.Add(amounts);
        }

        OrderMetrics.ComputeOrderTotal(order, NoOverrides).ShouldBe(c.ExpectedTotal);
        rows.Select(r => new SeniorPwdRowAmountsCase(r.Covered, r.VatExempt, r.Discount)).ToList().ShouldBe(c.ExpectedRows);
    }

    [Theory]
    [MemberData(nameof(SeniorPwdQuotedCaseNames))]
    public void SeniorPwdQuoted_MatchesTheSharedCase(string name)
    {
        var c = Loaded.Value.SeniorPwdQuoted.Single(x => x.Name == name);
        var lines = c.Lines
            .Select(l => new QuotedLine(l.Price, l.AddOns.Sum(a => a.Price * a.Quantity), l.Quantity, l.Covered))
            .ToList();
        var bundles = c.Bundles.Select(b => (b.UnitPrice, b.Quantity)).ToList();

        var quotedTotal = OrderMetrics.QuotedTotal(lines, bundles);

        quotedTotal.ShouldBe(c.ExpectedQuotedTotal);
        OrderMetrics.SeniorPwdReductionOf(lines, c.VatRegistered).ShouldBe(c.ExpectedCurrentReduction);
        OrderMetrics.ReductionShown(quotedTotal, c.RegisterTotal).ShouldBe(c.ExpectedShownReduction);
        OrderMetrics.ExpectedTotal(
            lines.Sum(l => OrderMetrics.LineTotal(l.UnitPrice, l.AddOnsPerUnit, l.Quantity)),
            OrderMetrics.BundlesTotal(bundles),
            c.ExpectedCurrentReduction).ShouldBe(c.ExpectedQuotedTotal - c.ExpectedCurrentReduction);
    }

    [Theory]
    [MemberData(nameof(SeniorPwdEligibilityCaseNames))]
    public void SeniorPwdEligibility_MatchesTheSharedCase(string name)
    {
        var c = Loaded.Value.SeniorPwdEligibility.Single(x => x.Name == name);

        SeniorPwdRules.IsEligibleLine(c.ProductEligible, c.HasPromotion, c.IsBundle).ShouldBe(c.Expected);
    }

    [Theory]
    [MemberData(nameof(OnboardingProgressCaseNames))]
    public void OnboardingProgress_MatchesTheSharedCase(string name)
    {
        var c = Loaded.Value.OnboardingProgress.Single(x => x.Name == name);
        var f = c.Facts;

        var progress = OnboardingRules.Evaluate(new OnboardingFacts(
            f.ShopDetailsFilled, f.ActiveProductCount, f.StaffCount, f.CompletedOrderCount, f.HasLogo, f.PlanAllowsBranches, f.BranchCount, f.SkippedSteps));

        progress.Percent.ShouldBe(c.ExpectedPercent);
        progress.IsComplete.ShouldBe(c.ExpectedComplete);
        progress.Steps.ToDictionary(s => s.Key, s => s.State.ToString().ToLowerInvariant()).ShouldBe(c.ExpectedStates);
    }

    [Theory]
    [MemberData(nameof(PasswordRulesCaseNames))]
    public void PasswordRules_MatchesTheSharedCase(string name)
    {
        var c = Loaded.Value.PasswordRules.Single(x => x.Name == name);

        PasswordRules.Check(c.Password, c.Username, c.ShopName).Problems.ShouldBe(c.Expected);
    }

    [Theory]
    [MemberData(nameof(OnboardingStuckCaseNames))]
    public void OnboardingStuck_MatchesTheSharedCase(string name)
    {
        var c = Loaded.Value.OnboardingStuck.Single(x => x.Name == name);

        OnboardingRules.IsStuck(c.CreatedAt, c.FirstOrderAt, c.Now).ShouldBe(c.Expected);
    }
}
