using Microsoft.AspNetCore.Authorization;
using Microsoft.Extensions.DependencyInjection;
using System.Security.Claims;
using WTF.Api.Common.Auth;

namespace WTF.Tests.Endpoints;

public class PolicyMatrixTests : IDisposable
{
    private static readonly string[] AllRoles =
        [AppRoles.Owner, AppRoles.Admin, AppRoles.AdminViewer, AppRoles.Cashier, AppRoles.ItemManager, AppRoles.StockManager, AppRoles.Kitchen];

    // Policy -> roles allowed. Kept independent of AppAuthorizationExtensions on purpose.
    private static readonly Dictionary<string, string[]> Expected = new()
    {
        [AppPolicies.ProductsRead] = [AppRoles.Owner, AppRoles.Admin, AppRoles.AdminViewer, AppRoles.Cashier],
        [AppPolicies.ProductsWrite] = [AppRoles.Owner, AppRoles.Admin],
        [AppPolicies.ProductsWriteScoped] = [AppRoles.Owner, AppRoles.Admin],
        [AppPolicies.UsersRead] = [AppRoles.Owner, AppRoles.Admin, AppRoles.AdminViewer],
        [AppPolicies.UsersWrite] = [AppRoles.Owner, AppRoles.Admin],
        [AppPolicies.RolesRead] = [AppRoles.Owner, AppRoles.Admin, AppRoles.AdminViewer],
        [AppPolicies.RolesManage] = [AppRoles.Owner],
        [AppPolicies.PromotionsRead] = [AppRoles.Owner, AppRoles.Admin, AppRoles.AdminViewer],
        [AppPolicies.PromotionsWrite] = [AppRoles.Owner, AppRoles.Admin],
        [AppPolicies.AuditRead] = [AppRoles.Owner],
        [AppPolicies.PlatformAdmin] = [AppRoles.PlatformAdmin],
        [AppPolicies.SubscriptionBilling] = [AppRoles.Owner, AppRoles.Admin],
        [AppPolicies.BrandManage] = [AppRoles.Owner, AppRoles.Admin],
        [AppPolicies.BranchesRead] = [AppRoles.Owner, AppRoles.Admin, AppRoles.AdminViewer],
        [AppPolicies.BranchesManage] = [AppRoles.Owner],
        [AppPolicies.SchemaScriptHistoryRead] = [AppRoles.Owner],
        [AppPolicies.OrdersRead] = [AppRoles.Owner, AppRoles.Admin, AppRoles.AdminViewer, AppRoles.Cashier],
        [AppPolicies.OrdersLive] = [AppRoles.Owner, AppRoles.Admin, AppRoles.AdminViewer, AppRoles.Cashier, AppRoles.Kitchen],
        [AppPolicies.KitchenRead] = [AppRoles.Owner, AppRoles.Admin, AppRoles.Cashier, AppRoles.Kitchen],
        [AppPolicies.KitchenUpdate] = [AppRoles.Owner, AppRoles.Admin, AppRoles.Cashier, AppRoles.Kitchen],
        [AppPolicies.OrdersWrite] = [AppRoles.Owner, AppRoles.Admin, AppRoles.Cashier],
        [AppPolicies.OrdersOverride] = [AppRoles.Owner, AppRoles.Admin],
        [AppPolicies.SeniorPwdApply] = [AppRoles.Owner, AppRoles.Admin, AppRoles.Cashier],
        [AppPolicies.OrdersSyncPolicy] = [AppRoles.Owner],
        [AppPolicies.OrderLinksManage] = [AppRoles.Owner, AppRoles.Admin, AppRoles.Cashier],
        [AppPolicies.CustomersRead] = [AppRoles.Owner, AppRoles.Admin, AppRoles.AdminViewer, AppRoles.Cashier],
        [AppPolicies.CustomersWrite] = [AppRoles.Owner, AppRoles.Admin, AppRoles.Cashier],
        [AppPolicies.ItemsRead] = [AppRoles.Owner, AppRoles.Admin, AppRoles.AdminViewer, AppRoles.ItemManager, AppRoles.StockManager],
        [AppPolicies.ItemsWrite] = [AppRoles.Owner, AppRoles.Admin, AppRoles.ItemManager],
        [AppPolicies.InventoryCostsRead] = [AppRoles.Owner, AppRoles.Admin, AppRoles.AdminViewer],
        [AppPolicies.InventoryCostsWrite] = [AppRoles.Owner, AppRoles.Admin],
        [AppPolicies.StockMovementsRead] = [AppRoles.Owner, AppRoles.Admin, AppRoles.AdminViewer, AppRoles.StockManager],
        [AppPolicies.StockMovementsWrite] = [AppRoles.Owner, AppRoles.Admin, AppRoles.StockManager],
        [AppPolicies.ChatRead] = [AppRoles.Owner, AppRoles.Admin, AppRoles.AdminViewer, AppRoles.Cashier],
        [AppPolicies.ChatWrite] = [AppRoles.Owner, AppRoles.Admin, AppRoles.Cashier],
        [AppPolicies.PurchasingRead] = [AppRoles.Owner, AppRoles.Admin, AppRoles.AdminViewer, AppRoles.StockManager],
        [AppPolicies.PurchasingWrite] = [AppRoles.Owner, AppRoles.Admin, AppRoles.StockManager],
        [AppPolicies.SuppliersRead] = [AppRoles.Owner, AppRoles.Admin, AppRoles.AdminViewer, AppRoles.StockManager],
        [AppPolicies.SuppliersWrite] = [AppRoles.Owner, AppRoles.Admin, AppRoles.StockManager],
        [AppPolicies.StockWasteWrite] = [AppRoles.Owner, AppRoles.Admin, AppRoles.StockManager, AppRoles.Cashier],
        [AppPolicies.StockWasteReview] = [AppRoles.Owner, AppRoles.Admin],
        [AppPolicies.WasteReasonsManage] = [AppRoles.Owner, AppRoles.Admin],
        [AppPolicies.WasteReasonsRead] = [AppRoles.Owner, AppRoles.Admin, AppRoles.AdminViewer, AppRoles.StockManager, AppRoles.Cashier],
        [AppPolicies.ExpensesRead] = [AppRoles.Owner, AppRoles.Admin, AppRoles.AdminViewer],
        [AppPolicies.ExpensesWrite] = [AppRoles.Owner, AppRoles.Admin],
        [AppPolicies.DashboardRead] = [AppRoles.Owner, AppRoles.Admin, AppRoles.AdminViewer],
        [AppPolicies.ReportsGenerate] = [AppRoles.Owner, AppRoles.Admin],
        [AppPolicies.ReportsRead] = [AppRoles.Owner, AppRoles.Admin, AppRoles.AdminViewer],
        [AppPolicies.RefundReasonsManage] = [AppRoles.Owner, AppRoles.Admin],
        [AppPolicies.OrdersVoidApprove] = [AppRoles.Owner, AppRoles.Admin],
        [AppPolicies.RefundReasonsRead] = [AppRoles.Owner, AppRoles.Admin, AppRoles.AdminViewer, AppRoles.Cashier],
    };

    private readonly EndpointTestHost _host = new();

    public void Dispose() => _host.Dispose();

    private static ClaimsPrincipal UserWithRoles(params string[] roles) =>
        new(new ClaimsIdentity(roles.Select(r => new Claim(ClaimTypes.Role, r)), "test"));

    private async Task<bool> IsAllowedAsync(string policy, ClaimsPrincipal user)
    {
        var authorization = _host.App.Services.GetRequiredService<IAuthorizationService>();
        return (await authorization.AuthorizeAsync(user, null, policy)).Succeeded;
    }

    public static TheoryData<string> Policies()
    {
        var data = new TheoryData<string>();
        foreach (var policy in Expected.Keys)
        {
            data.Add(policy);
        }

        return data;
    }

    [Fact]
    public void EveryAppPolicyHasAnExpectation()
    {
        var defined = typeof(AppPolicies).GetFields().Where(f => f.IsLiteral).Select(f => (string)f.GetRawConstantValue()!);

        defined.Except(Expected.Keys).ShouldBeEmpty();
        Expected.Keys.Except(defined).ShouldBeEmpty();
    }

    [Theory]
    [MemberData(nameof(Policies))]
    public async Task Policy_AdmitsExactlyTheExpectedRoles(string policy)
    {
        foreach (var role in AllRoles)
        {
            var allowed = await IsAllowedAsync(policy, UserWithRoles(role));

            allowed.ShouldBe(Expected[policy].Contains(role), $"{policy} for {role}");
        }
    }

    [Theory]
    [MemberData(nameof(Policies))]
    public async Task Policy_DeniesUsersWithNoRolesOrAnUnknownRole(string policy)
    {
        (await IsAllowedAsync(policy, UserWithRoles())).ShouldBeFalse();
        (await IsAllowedAsync(policy, UserWithRoles("Stranger"))).ShouldBeFalse();
    }

    [Theory]
    [MemberData(nameof(Policies))]
    public async Task Policy_DeniesAnonymousUsers(string policy)
    {
        (await IsAllowedAsync(policy, new ClaimsPrincipal(new ClaimsIdentity()))).ShouldBeFalse();
    }

    [Theory]
    [MemberData(nameof(Policies))]
    public async Task Policy_AdmitsAUserHoldingAnAllowedRoleAmongOthers(string policy)
    {
        var user = UserWithRoles("Stranger", Expected[policy][0]);

        (await IsAllowedAsync(policy, user)).ShouldBeTrue();
    }

    [Fact]
    public void Owner_IsAllowedEverywhere()
    {
        // The platform area is outside every shop: not even a shop's Owner may enter it.
        Expected.Where(p => p.Key != AppPolicies.PlatformAdmin).Select(p => p.Value).ShouldAllBe(roles => roles.Contains(AppRoles.Owner));
        Expected[AppPolicies.PlatformAdmin].ShouldBe([AppRoles.PlatformAdmin]);
    }

    [Fact]
    public void WritePolicies_NeverAdmitAdminViewer()
    {
        Expected.Where(p => p.Key.EndsWith("Write", StringComparison.Ordinal) || p.Key == AppPolicies.OrdersOverride || p.Key == AppPolicies.ReportsGenerate)
            .ShouldAllBe(p => !p.Value.Contains(AppRoles.AdminViewer));
    }
}
