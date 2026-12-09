using Microsoft.EntityFrameworkCore;
using NSubstitute;
using WTF.Api.Common.Auth;
using WTF.Api.Features.Audit.Enums;
using WTF.Api.Features.Refunds;
using WTF.Api.Services;
using WTF.Calculations.Orders;
using WTF.Tests.Infrastructure;

namespace WTF.Tests.Features.Orders;

public class RefundReasonHandlerTests
{
    private readonly string _db = TestDb.NewName();
    private readonly Guid _adminId = Guid.NewGuid();
    private readonly IAuditService _audit = TestFakes.Audit();

    [Fact]
    public async Task Create_TrimsNameAndSavesActiveCustomReason()
    {
        var result = await Create().Handle(new CreateRefundReasonCommand("  Cold drink  ", true, RefundRules.AppliesToRefund, 15), default);

        result.Name.ShouldBe("Cold drink");
        result.RequiresNote.ShouldBeTrue();
        result.AppliesTo.ShouldBe(RefundRules.AppliesToRefund);
        result.IsActive.ShouldBeTrue();
        result.IsSystem.ShouldBeFalse();

        await using var db = TestDb.Create(_db);
        var saved = await db.RefundReasons.SingleAsync();
        saved.CreatedBy.ShouldBe(_adminId);
        await _audit.Received(1).LogAsync(
            AuditAction.RefundReasonCreated,
            AuditEntityType.RefundReason,
            saved.Id.ToString(),
            Arg.Any<object?>(),
            Arg.Any<object?>(),
            _adminId,
            Arg.Any<CancellationToken>());
    }

    [Theory]
    [InlineData(null)]
    [InlineData("  ")]
    public async Task Create_BlankName_Throws(string? name)
    {
        var ex = await Should.ThrowAsync<InvalidOperationException>(
            () => Create().Handle(new CreateRefundReasonCommand(name, false, 3, 0), default));

        ex.Message.ShouldBe("Enter a name for the reason.");
        await _audit.DidNotReceiveWithAnyArgs().LogAsync(default, default, default!);
    }

    [Fact]
    public async Task Create_NameOverEightyCharacters_Throws()
    {
        var ex = await Should.ThrowAsync<InvalidOperationException>(
            () => Create().Handle(new CreateRefundReasonCommand(new string('a', 81), false, 3, 0), default));

        ex.Message.ShouldBe("The reason name can be at most 80 characters.");
    }

    [Theory]
    [InlineData(0)]
    [InlineData(4)]
    public async Task Create_AppliesToOutsideOneToThree_Throws(int appliesTo)
    {
        var ex = await Should.ThrowAsync<InvalidOperationException>(
            () => Create().Handle(new CreateRefundReasonCommand("Odd", false, appliesTo, 0), default));

        ex.Message.ShouldBe("Choose whether the reason is for cancels, refunds or both.");
    }

    [Fact]
    public async Task Create_DuplicateNameIgnoringCase_Throws()
    {
        RefundSeed.Reason(_db, "Payment problem");

        var ex = await Should.ThrowAsync<InvalidOperationException>(
            () => Create().Handle(new CreateRefundReasonCommand(" PAYMENT PROBLEM ", false, 3, 0), default));

        ex.Message.ShouldBe("A reason named \"PAYMENT PROBLEM\" already exists.");
    }

    [Fact]
    public async Task Update_ChangesFieldsAndAudits()
    {
        var id = RefundSeed.Reason(_db, "Spilled");

        var result = await Update().Handle(new UpdateRefundReasonCommand(id, " Spilled drink ", true, RefundRules.AppliesToCancel, 3), default);

        result.ShouldNotBeNull();
        result.Name.ShouldBe("Spilled drink");
        result.AppliesTo.ShouldBe(RefundRules.AppliesToCancel);
        await using var db = TestDb.Create(_db);
        (await db.RefundReasons.SingleAsync(r => r.Id == id)).UpdatedBy.ShouldBe(_adminId);
        await _audit.Received(1).LogAsync(
            AuditAction.RefundReasonUpdated,
            AuditEntityType.RefundReason,
            id.ToString(),
            Arg.Any<object?>(),
            Arg.Any<object?>(),
            _adminId,
            Arg.Any<CancellationToken>());
    }

    [Fact]
    public async Task Update_NameOfAnotherReason_Throws()
    {
        RefundSeed.Reason(_db, "Expired");
        var id = RefundSeed.Reason(_db, "Spilled");

        await Should.ThrowAsync<InvalidOperationException>(
            () => Update().Handle(new UpdateRefundReasonCommand(id, "expired", false, 3, 1), default));
    }

    [Fact]
    public async Task Update_SystemReasonThatNeedsNote_CannotTurnNoteOff()
    {
        var id = RefundSeed.Reason(_db, "Other", requiresNote: true, system: true);

        var ex = await Should.ThrowAsync<InvalidOperationException>(
            () => Update().Handle(new UpdateRefundReasonCommand(id, "Other", false, 3, 0), default));

        ex.Message.ShouldBe("\"Other\" is a built-in reason and always needs a note.");
    }

    [Fact]
    public async Task Update_Unknown_ReturnsNull()
    {
        (await Update().Handle(new UpdateRefundReasonCommand(999_999, "X", false, 3, 0), default)).ShouldBeNull();
    }

    [Fact]
    public async Task Deactivate_CustomReason_SetsInactiveAndAudits()
    {
        var id = RefundSeed.Reason(_db, "Staff meal");

        var result = await new DeactivateRefundReasonHandler(TestDb.Create(_db), TestRequest.As(_adminId, AppRoles.Admin), _audit)
            .Handle(new DeactivateRefundReasonCommand(id), default);

        result!.IsActive.ShouldBeFalse();
        await _audit.Received(1).LogAsync(
            AuditAction.RefundReasonDeactivated,
            AuditEntityType.RefundReason,
            id.ToString(),
            Arg.Any<object?>(),
            Arg.Any<object?>(),
            _adminId,
            Arg.Any<CancellationToken>());
    }

    [Fact]
    public async Task Deactivate_SystemReason_Throws()
    {
        var id = RefundSeed.Reason(_db, "Other", system: true);

        var ex = await Should.ThrowAsync<InvalidOperationException>(
            () => new DeactivateRefundReasonHandler(TestDb.Create(_db), TestRequest.As(_adminId, AppRoles.Admin), _audit)
                .Handle(new DeactivateRefundReasonCommand(id), default));

        ex.Message.ShouldBe("\"Other\" is a built-in reason and cannot be deactivated.");
    }

    [Fact]
    public async Task Restore_InactiveReason_ReactivatesAndAudits()
    {
        var id = RefundSeed.Reason(_db, "Staff meal", active: false);

        var result = await new RestoreRefundReasonHandler(TestDb.Create(_db), TestRequest.As(_adminId, AppRoles.Admin), _audit)
            .Handle(new RestoreRefundReasonCommand(id), default);

        result!.IsActive.ShouldBeTrue();
        await _audit.Received(1).LogAsync(
            AuditAction.RefundReasonRestored,
            AuditEntityType.RefundReason,
            id.ToString(),
            Arg.Any<object?>(),
            Arg.Any<object?>(),
            _adminId,
            Arg.Any<CancellationToken>());
    }

    [Fact]
    public async Task Get_ReturnsActiveOnlyOrderedBySortOrderThenName()
    {
        RefundSeed.Reason(_db, "Zeta", sortOrder: 1);
        RefundSeed.Reason(_db, "Alpha", sortOrder: 1);
        RefundSeed.Reason(_db, "First", sortOrder: 0);
        RefundSeed.Reason(_db, "Hidden", sortOrder: 0, active: false);

        var result = await new GetRefundReasonsHandler(TestDb.Create(_db)).Handle(new GetRefundReasonsQuery(), default);

        result.Select(r => r.Name).ShouldBe(["First", "Alpha", "Zeta"]);
    }

    [Fact]
    public async Task Get_AppliesTo_ShortensTheListToThatKind()
    {
        RefundSeed.Reason(_db, "Both", appliesTo: RefundRules.AppliesToBoth, sortOrder: 1);
        RefundSeed.Reason(_db, "Refund only", appliesTo: RefundRules.AppliesToRefund, sortOrder: 2);
        RefundSeed.Reason(_db, "Cancel only", appliesTo: RefundRules.AppliesToCancel, sortOrder: 3);

        var cancels = await new GetRefundReasonsHandler(TestDb.Create(_db)).Handle(new GetRefundReasonsQuery(false, RefundRules.AppliesToCancel), default);
        var refunds = await new GetRefundReasonsHandler(TestDb.Create(_db)).Handle(new GetRefundReasonsQuery(false, RefundRules.AppliesToRefund), default);

        cancels.Select(r => r.Name).ShouldBe(["Both", "Cancel only"]);
        refunds.Select(r => r.Name).ShouldBe(["Both", "Refund only"]);
    }

    private CreateRefundReasonHandler Create() => new(TestDb.Create(_db), TestRequest.As(_adminId, AppRoles.Admin), _audit);

    private UpdateRefundReasonHandler Update() => new(TestDb.Create(_db), TestRequest.As(_adminId, AppRoles.Admin), _audit);
}
