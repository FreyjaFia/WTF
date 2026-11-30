namespace WTF.Api.Common.Tenancy;

public sealed class ShopUnavailableException(string shopName, string? phone) : Exception(DefaultMessage)
{
    public const string DefaultMessage = "This shop can't take orders right now.";

    public string ShopName { get; } = shopName;

    public string? Phone { get; } = phone;
}
