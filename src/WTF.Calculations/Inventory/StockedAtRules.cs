namespace WTF.Calculations.Inventory;

public enum StockedAtProblem
{
    None = 0,
    NoBranch = 1,
    HoldsStock = 2
}

public record StockedBranchState(string Code, bool IsStocked, decimal Quantity);

public record StockedAtVerdict(StockedAtProblem Problem, string? BlockingCode = null, decimal BlockingQuantity = 0m);

public static class StockedAtRules
{
    // An item must stay carried by at least one branch, and a branch that still holds some cannot stop carrying it:
    // the stock has to be moved or written off first, so no quantity is ever hidden.
    public static StockedAtVerdict Check(IReadOnlyCollection<StockedBranchState> branches, IReadOnlyCollection<string> stockedCodes)
    {
        if (branches.Count == 0)
        {
            return new StockedAtVerdict(StockedAtProblem.None);
        }

        if (!branches.Any(b => stockedCodes.Contains(b.Code)))
        {
            return new StockedAtVerdict(StockedAtProblem.NoBranch);
        }

        var blocking = branches
            .Where(b => !stockedCodes.Contains(b.Code) && b.Quantity != 0m)
            .OrderBy(b => b.Code, StringComparer.Ordinal)
            .FirstOrDefault();

        return blocking is null
            ? new StockedAtVerdict(StockedAtProblem.None)
            : new StockedAtVerdict(StockedAtProblem.HoldsStock, blocking.Code, blocking.Quantity);
    }

    // What the branches that carry the item should hold together: a branch that does not stock it adds nothing.
    public static decimal ParTotal(decimal? shopPar, IEnumerable<(bool IsStocked, decimal? BranchPar)> branches) =>
        ReorderRules.ParTotal(shopPar, branches.Where(b => b.IsStocked).Select(b => b.BranchPar));

    // "All 3", or the codes of the branches, at most two and then "+N", so a chip stays short on a phone.
    public static string Summary(IReadOnlyList<string> stockedCodes, int branchCount)
    {
        if (stockedCodes.Count == 0)
        {
            return "None";
        }

        if (stockedCodes.Count == branchCount)
        {
            return $"All {branchCount}";
        }

        var shown = stockedCodes.Take(2);
        var more = stockedCodes.Count - 2;
        return more > 0 ? $"{string.Join(", ", shown)} +{more}" : string.Join(", ", shown);
    }
}
