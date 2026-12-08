using Microsoft.EntityFrameworkCore;
using WTF.Api.Features.OrderLinks;
using WTF.Api.Features.OrderLinks.DTOs;
using WTF.Domain.Entities;
using WTF.Domain.Tenancy;
using WTF.Tests.Infrastructure;

namespace WTF.Tests.Branches;

public class OrderLinkBranchTests
{
    private static readonly Guid Tenant = TenantDefaults.DefaultTenantId;

    private readonly string _dbName = TestDb.NewName();
    private readonly Guid _staffId = Guid.NewGuid();
    private readonly Guid _main;
    private readonly Guid _cebu = Guid.NewGuid();
    private readonly Guid _closed = Guid.NewGuid();
    private readonly Guid _customerId = Guid.NewGuid();

    public OrderLinkBranchTests()
    {
        using var db = TestDb.Create(_dbName);
        _main = db.Branches.Single(b => b.IsMain).Id;
        db.Branches.Add(new Branch { Id = _closed, TenantId = Tenant, Name = "Old Davao", Code = "DVO", TimeZone = "Asia/Manila", IsActive = false, CreatedAt = DateTime.UtcNow });
        db.Customers.Add(new Customer { Id = _customerId, FirstName = "Ana", LastName = "Cruz", Address = "12 Mabini St", IsActive = true, AllowOrderingLink = true, CreatedAt = DateTime.UtcNow, CreatedBy = _staffId });
        db.SaveChanges();
    }

    private void AddCebu()
    {
        using var db = TestDb.Create(_dbName);
        db.Branches.Add(new Branch { Id = _cebu, TenantId = Tenant, Name = "Cebu IT Park", Code = "CEB", TimeZone = "Asia/Manila", IsActive = true, CreatedAt = DateTime.UtcNow });
        db.SaveChanges();
    }

    private CreateOrderLinkHandler Create() => new(TestDb.Create(_dbName), TestRequest.As(_staffId), TestFakes.Audit());

    private async Task<ShortLink> AddLinkAsync(Guid branchId)
    {
        var link = new ShortLink
        {
            Id = Guid.NewGuid(),
            Token = OrderLinkToken.Generate(),
            TargetType = OrderLinkToken.TargetType,
            TargetId = _customerId,
            BranchId = branchId,
            CreatedAt = DateTime.UtcNow.AddHours(-1),
            CreatedBy = _staffId,
        };
        await TestDb.SaveAsync(_dbName, link);
        return link;
    }

    private Task<PublicOrderLinkDto?> OpenAsync(string token) =>
        new GetPublicOrderLinkHandler(TestDb.Create(_dbName), TestRequest.None(), TestFakes.Features)
            .Handle(new GetPublicOrderLinkQuery(token), CancellationToken.None);

    [Fact]
    public async Task TheCustomerPage_DoesNotNameTheBranch_ForAShopWithOneBranch()
    {
        var link = await AddLinkAsync(_main);

        var page = await OpenAsync(link.Token);

        page.ShouldNotBeNull();
        page.BranchName.ShouldBeNull();
        page.BranchCode.ShouldBeNull();
    }

    [Fact]
    public async Task TheCustomerPage_NamesTheLinksBranch_OnceTheShopHasMoreThanOne()
    {
        AddCebu();
        var link = await AddLinkAsync(_cebu);

        var page = await OpenAsync(link.Token);

        page.ShouldNotBeNull();
        page.BranchName.ShouldBe("Cebu IT Park");
        page.BranchCode.ShouldBe("CEB");
    }

    [Fact]
    public async Task CreatingALink_UsesTheBranchTheStaffMemberWorksIn_AndNamesIt()
    {
        AddCebu();

        var created = await Create().Handle(new CreateOrderLinkCommand(_customerId, null), CancellationToken.None);

        created.ShouldNotBeNull();
        created.BranchName.ShouldBe(MainName());
        await using var db = TestDb.Create(_dbName);
        (await db.ShortLinks.SingleAsync()).BranchId.ShouldBe(_main);
    }

    [Fact]
    public async Task TheLinkList_NamesEachLinksBranch_OnlyForAMultiBranchShop()
    {
        var first = await AddLinkAsync(_main);
        var single = await new GetOrderLinksHandler(TestDb.Create(_dbName)).Handle(new GetOrderLinksQuery(_customerId), CancellationToken.None);
        single!.Single(l => l.Id == first.Id).BranchName.ShouldBeNull();

        AddCebu();
        await AddLinkAsync(_cebu);
        var list = await new GetOrderLinksHandler(TestDb.Create(_dbName)).Handle(new GetOrderLinksQuery(_customerId), CancellationToken.None);

        list!.Select(l => l.BranchName).Order().ShouldBe(["Cebu IT Park", MainName()]);
    }

    private string MainName()
    {
        using var db = TestDb.Create(_dbName);
        return db.Branches.Single(b => b.Id == _main).Name;
    }
}
