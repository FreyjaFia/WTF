namespace WTF.Api.Features.OrderLinks.DTOs;

public record OrderLinkDto(
    Guid Id,
    string Token,
    string Status,
    DateTime CreatedAt,
    string? CreatedByName,
    DateTime? ExpiresAt,
    DateTime? RevokedAt,
    DateTime? LastUsedAt,
    int OrdersCount = 0,
    string? BranchName = null,
    string? BranchCode = null
);

public record OrderingLinkAccessDto(bool AllowOrderingLink, int RevokedLinks);
