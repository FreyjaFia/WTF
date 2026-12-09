using WTF.Calculations.Kitchen;

namespace WTF.Tests.Calculations;

public class KitchenAlertRulesTests
{
    private static KitchenLine Line(string label, int quantity) => new(label, label, quantity);

    [Fact]
    public void TicketBody_ListsTheFirstThreeLines_ThenHowManyAreLeft()
    {
        var body = KitchenAlertRules.TicketBody([Line("Latte (Iced)", 2), Line("Croissant", 1), Line("Mocha", 1), Line("Brownie", 1), Line("Tea", 3)]);

        body.ShouldBe("2x Latte (Iced), 1x Croissant, 1x Mocha, +2 more");
    }

    [Fact]
    public void TicketBody_WithThreeLinesOrFewer_ListsThemAll()
    {
        KitchenAlertRules.TicketBody([Line("Latte", 1)]).ShouldBe("1x Latte");
        KitchenAlertRules.TicketBody([Line("Latte", 1), Line("Mocha", 2), Line("Tea", 1)]).ShouldBe("1x Latte, 2x Mocha, 1x Tea");
    }

    [Fact]
    public void TicketBody_WithNoLines_PointsToTheBoard()
    {
        KitchenAlertRules.TicketBody([]).ShouldBe("Open the kitchen board.");
    }

    [Theory]
    [InlineData(1, false)]
    [InlineData(3, false)]
    [InlineData(4, true)]
    [InlineData(12, true)]
    public void IsBurst_StartsAfterTheThirdTicketInTheWindow(int tickets, bool expected)
    {
        KitchenAlertRules.IsBurst(tickets).ShouldBe(expected);
    }

    [Fact]
    public void Titles_UseTheOrderLabelTheShopReads()
    {
        KitchenAlertRules.TicketTitle("#12").ShouldBe("Kitchen ticket #12");
        KitchenAlertRules.TicketTitle("MKT-0042").ShouldBe("Kitchen ticket MKT-0042");
        KitchenAlertRules.ChangedTitle("#12").ShouldBe("Order #12 changed");
        KitchenAlertRules.AddedTitle("#12").ShouldBe("Order #12: items added");
        KitchenAlertRules.StopTitle("#12").ShouldBe("Stop making order #12");
        KitchenAlertRules.ReadyTitle("#12").ShouldBe("Order #12 is ready");
        KitchenAlertRules.BurstTitle(5).ShouldBe("5 new kitchen tickets");
    }

    [Fact]
    public void StopBody_NamesWhoCancelled_WhenKnown()
    {
        KitchenAlertRules.StopBody("Maria").ShouldBe("Cancelled by Maria");
        KitchenAlertRules.StopBody(null).ShouldBe("Cancelled");
        KitchenAlertRules.StopBody("  ").ShouldBe("Cancelled");
    }

    [Fact]
    public void ReadyBody_IsTheCustomersFirstNameOrTheOrderLabel()
    {
        KitchenAlertRules.ReadyBody("Ana", "#12").ShouldBe("Ana");
        KitchenAlertRules.ReadyBody(null, "#12").ShouldBe("#12");
        KitchenAlertRules.ReadyBody("", "MKT-0042").ShouldBe("MKT-0042");
    }

    [Theory]
    [InlineData("Ana Santos", "Ana")]
    [InlineData("Ana", "Ana")]
    [InlineData("  Ana  Santos ", "Ana")]
    [InlineData(null, "")]
    [InlineData("", "")]
    public void FirstName_KeepsOnlyTheFirstWord(string? full, string expected)
    {
        KitchenAlertRules.FirstName(full).ShouldBe(expected);
    }
}
