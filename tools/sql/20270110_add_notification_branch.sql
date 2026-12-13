SET QUOTED_IDENTIFIER ON;
SET ANSI_NULLS ON;
SET NOCOUNT ON;
SET XACT_ABORT ON;
GO

-- Release B, branch awareness: every notification says which branch it is about (see docs/roadmap/branch-awareness.md).
--   Notifications.BranchId - the branch of the record the row opens (order, stock alert, waste, transfer). Null for rows that
--                            belong to no branch (subscription, login lock). The app switches to that branch before opening.
--   Backfill               - best effort and bounded: unread rows and rows of the last 30 days. Order kinds take the order's
--                            branch, stock alert rows take the branch kept in their Data. Anything unmatched stays null and
--                            keeps working through the old lookup.
--   IX_PurchaseOrders_Tenant_Branch_Status_Created - the purchase order list filters by branch, status and date.
-- Safe to run twice. Never overwrites a branch that is already set.

IF COL_LENGTH(N'dbo.Notifications', N'BranchId') IS NULL
BEGIN
    ALTER TABLE dbo.Notifications ADD BranchId UNIQUEIDENTIFIER NULL;
END
GO

IF NOT EXISTS (SELECT 1 FROM sys.foreign_keys WHERE name = N'FK_Notifications_Branches')
BEGIN
    ALTER TABLE dbo.Notifications ADD CONSTRAINT FK_Notifications_Branches FOREIGN KEY (BranchId) REFERENCES dbo.Branches (Id);
END
GO

UPDATE n
SET n.BranchId = o.BranchId
FROM dbo.Notifications n
JOIN dbo.Orders o ON o.Id = n.SubjectId AND o.TenantId = n.TenantId
WHERE n.BranchId IS NULL
  AND n.Kind IN (N'OrderCreated', N'OnlineOrder', N'OrderStatus', N'OrderReady', N'OrderMessage', N'KitchenTicket', N'KitchenChange', N'KitchenStop', N'VoidRequested', N'VoidDecided')
  AND (n.ReadAt IS NULL OR n.CreatedAt >= DATEADD(DAY, -30, SYSUTCDATETIME()));
GO

UPDATE n
SET n.BranchId = b.Id
FROM dbo.Notifications n
JOIN dbo.Branches b ON b.Id = TRY_CAST(JSON_VALUE(n.Data, N'$.branchId') AS UNIQUEIDENTIFIER) AND b.TenantId = n.TenantId
WHERE n.BranchId IS NULL
  AND n.Kind = N'StockAlert'
  AND ISJSON(n.Data) = 1
  AND (n.ReadAt IS NULL OR n.CreatedAt >= DATEADD(DAY, -30, SYSUTCDATETIME()));
GO

UPDATE n
SET n.BranchId = w.BranchId
FROM dbo.Notifications n
JOIN dbo.StockWastes w ON w.Id = n.SubjectId AND w.TenantId = n.TenantId
WHERE n.BranchId IS NULL
  AND n.Kind = N'WasteReview'
  AND (n.ReadAt IS NULL OR n.CreatedAt >= DATEADD(DAY, -30, SYSUTCDATETIME()));
GO

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'IX_PurchaseOrders_Tenant_Branch_Status_Created' AND object_id = OBJECT_ID(N'dbo.PurchaseOrders'))
BEGIN
    CREATE INDEX IX_PurchaseOrders_Tenant_Branch_Status_Created
        ON dbo.PurchaseOrders (TenantId, BranchId, Status, CreatedAt DESC);
END
GO
