namespace WTF.Calculations.Onboarding;

public enum OnboardingStepState
{
    Todo = 0,
    Done = 1,
    Skipped = 2
}

public readonly record struct OnboardingFacts(
    bool ShopDetailsFilled,
    int ActiveProductCount,
    int StaffCount,
    int CompletedOrderCount,
    bool HasLogo,
    bool PlanAllowsBranches,
    int BranchCount,
    IReadOnlyCollection<string> SkippedSteps);

public readonly record struct OnboardingStep(string Key, bool Required, OnboardingStepState State);

public readonly record struct OnboardingProgress(IReadOnlyList<OnboardingStep> Steps, int Percent, bool IsComplete);

// One rule for "how far along is this shop". Progress is worked out from what the shop really has, so deleting a product
// later moves the bar back; only a skipped step is remembered. A shop with no onboarding row at all counts as complete,
// which callers decide before asking here.
public static class OnboardingRules
{
    public const string ShopDetails = "shop-details";
    public const string Menu = "menu";
    public const string Staff = "staff";
    public const string FirstOrder = "first-order";
    public const string Logo = "logo";
    public const string Branches = "branches";

    public const int StuckAfterDays = 7;

    private static readonly string[] SkippableKeys = [Menu, Staff, Logo, Branches];

    public static bool CanSkip(string key) => SkippableKeys.Contains(key);

    public static bool IsKnownStep(string key) =>
        key is ShopDetails or Menu or Staff or FirstOrder or Logo or Branches;

    public static OnboardingProgress Evaluate(OnboardingFacts facts)
    {
        var steps = new List<OnboardingStep>
        {
            Step(ShopDetails, true, facts.ShopDetailsFilled, facts),
            Step(Menu, true, facts.ActiveProductCount >= 1, facts),
            Step(Staff, true, facts.StaffCount >= 1, facts),
            Step(FirstOrder, true, facts.CompletedOrderCount >= 1, facts),
            Step(Logo, false, facts.HasLogo, facts)
        };

        // A shop that cannot have a second branch is never shown the row.
        if (facts.PlanAllowsBranches)
        {
            steps.Add(Step(Branches, false, facts.BranchCount >= 2, facts));
        }

        var required = steps.Where(s => s.Required).ToList();
        var finished = required.Count(s => s.State != OnboardingStepState.Todo);
        var percent = required.Count == 0 ? 100 : (int)Math.Round(finished * 100m / required.Count, MidpointRounding.AwayFromZero);

        return new OnboardingProgress(steps, percent, finished == required.Count);
    }

    public static bool IsStuck(DateTime createdAtUtc, DateTime? firstOrderAtUtc, DateTime nowUtc) =>
        firstOrderAtUtc is null && (nowUtc - createdAtUtc).TotalDays >= StuckAfterDays;

    public static double? DaysToFirstOrder(DateTime createdAtUtc, DateTime? firstOrderAtUtc) =>
        firstOrderAtUtc is { } first ? Math.Round(Math.Max(0, (first - createdAtUtc).TotalDays), 1) : null;

    private static OnboardingStep Step(string key, bool required, bool done, OnboardingFacts facts)
    {
        var state = done
            ? OnboardingStepState.Done
            : CanSkip(key) && facts.SkippedSteps.Contains(key) ? OnboardingStepState.Skipped : OnboardingStepState.Todo;
        return new OnboardingStep(key, required, state);
    }
}
