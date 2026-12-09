using WTF.Calculations.Orders;

namespace WTF.Tests.Calculations;

public class OrderAlertRulesTests
{
    [Fact]
    public void CreatedTitle_SaysCompletedForAPaidOrder_AndCreatedOtherwise()
    {
        OrderAlertRules.CreatedTitle(true).ShouldBe("Order completed");
        OrderAlertRules.CreatedTitle(false).ShouldBe("New order created");
    }

    [Fact]
    public void OrderBody_ShowsThePriceOnlyToPeopleWhoSeePrices()
    {
        OrderAlertRules.OrderBody("MKT-0042", 1234.5m, true).ShouldBe("Order MKT-0042 • PHP 1,234.50");
        OrderAlertRules.OrderBody("MKT-0042", 1234.5m, false).ShouldBe("Order MKT-0042");
    }

    [Fact]
    public void StatusTitle_NamesTheStatus()
    {
        OrderAlertRules.StatusTitle("refunded").ShouldBe("Order refunded");
    }

    [Theory]
    [InlineData("Maria Cruz", "Pickup", true, "Order #42 · Maria Cruz · Pickup · PHP 360.00")]
    [InlineData("  Maria  ", "Delivery", false, "Order #42 · Maria · Delivery")]
    [InlineData(null, "Pickup", true, "Order #42 · Pickup · PHP 360.00")]
    [InlineData("", null, true, "Order #42 · PHP 360.00")]
    public void OnlineOrderBody_JoinsWhatIsKnown(string? customer, string? fulfillment, bool seesPrices, string expected)
    {
        OrderAlertRules.OnlineOrderBody("#42", customer, fulfillment, 360m, seesPrices).ShouldBe(expected);
    }

    [Fact]
    public void Message_UsesTheCustomerNameOrCustomer()
    {
        OrderAlertRules.MessageTitle("#42").ShouldBe("New message on order #42");
        OrderAlertRules.MessageBody("Maria", "Oat milk please").ShouldBe("Maria: Oat milk please");
        OrderAlertRules.MessageBody(" ", "Hi").ShouldBe("Customer: Hi");
    }
}
