SET QUOTED_IDENTIFIER ON;
SET ANSI_NULLS ON;
SET NOCOUNT ON;
SET XACT_ABORT ON;
GO

-- Release B, branch awareness: "Stocked at" (see docs/roadmap/branch-awareness.md).
--   ItemBranchStocks.IsStocked - 1 when the branch keeps the item in stock (the default, so a deploy changes nothing), 0 when
--                                the branch does not carry it. The row stays either way: history, movements and reports keep
--                                working, and ticking the branch again brings back its levels and cost. Not stocked means not
--                                tracked: no alerts, no reorder, no pickers.
--   IX_ItemBranchStocks_Tenant_Branch_Stocked - the stock list, alerts and reorder read exactly these columns.
-- The old API keeps working against the new column (the default makes its inserts stocked rows).
-- Safe to run twice. Never changes an existing row.

IF COL_LENGTH(N'dbo.ItemBranchStocks', N'IsStocked') IS NULL
BEGIN
    ALTER TABLE dbo.ItemBranchStocks ADD IsStocked BIT NOT NULL
        CONSTRAINT DF_ItemBranchStock_IsStocked DEFAULT (1);
END
GO

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'IX_ItemBranchStocks_Tenant_Branch_Stocked' AND object_id = OBJECT_ID(N'dbo.ItemBranchStocks'))
BEGIN
    CREATE INDEX IX_ItemBranchStocks_Tenant_Branch_Stocked
        ON dbo.ItemBranchStocks (TenantId, BranchId, IsStocked)
        INCLUDE (ItemId, CurrentQuantity);
END
GO

-- Check only: shops with an item that no branch carries (must be none, an item carried nowhere is an archived item).
DECLARE @carriedNowhere INT =
(
    SELECT COUNT(*)
    FROM dbo.Items i
    WHERE NOT EXISTS (SELECT 1 FROM dbo.ItemBranchStocks s WHERE s.ItemId = i.Id AND s.IsStocked = 1)
      AND EXISTS (SELECT 1 FROM dbo.ItemBranchStocks s WHERE s.ItemId = i.Id)
);
PRINT CONCAT(N'Items carried at no branch: ', @carriedNowhere);
GO
