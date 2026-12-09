SET QUOTED_IDENTIFIER ON;
SET ANSI_NULLS ON;
SET NOCOUNT ON;
SET XACT_ABORT ON;
GO

-- Release A3: refunds with reasons (see docs/roadmap/release-a-security.md).
--   RefundReasons - the shop's list of why an order was cancelled or refunded. AppliesTo 1 cancel, 2 refund, 3 both.
--                   RequiresNote makes the person write a note. IsSystem rows (the catch-all "Other") cannot be deactivated.
--   OrderRefunds  - one structured record per cancelled or refunded order: kind (1 cancelled, 2 refunded), the reason (id and
--                   the name as it was, so a rename keeps history readable), the note, the amount given back (Amount, and
--                   TipsAmount for tips), how the money went back, how many lines were not returned to stock, who asked and
--                   who approved (ApprovalMode 0 none needed, 1 direct permission, 2 on the spot, 3 remote request).
--                   VoidRequestId is filled by the manager approval slice later (a plain column until then).
--                   Amount is NULL on rows made from old orders: the amount cannot be worked out safely in SQL (promotions,
--                   Senior/PWD, add-on overrides), so the reports keep computing it from the order for those.
--   Backfill      - one OrderRefunds row for every existing Cancelled or Refunded order, reason 'Not recorded'.
--   Defaults      - the default reasons for every existing shop that has none yet.
--   Permissions   - refundreasons.read and refundreasons.manage. Built-in roles get them from code; custom roles that hold
--                   orders.write get .read, custom roles that hold wastereasons.manage get .manage. The copy runs once only
--                   (PlatformAuditLog 'RefundReasonRoleCopy'), so a later run does not give back what a shop removed.
-- Safe to run twice. Never changes an existing row.

IF OBJECT_ID(N'dbo.RefundReasons', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.RefundReasons
    (
        Id INT IDENTITY(1, 1) NOT NULL,
        Name NVARCHAR(80) NOT NULL,
        RequiresNote BIT NOT NULL
            CONSTRAINT DF_RefundReasons_RequiresNote DEFAULT (0),
        AppliesTo TINYINT NOT NULL
            CONSTRAINT DF_RefundReasons_AppliesTo DEFAULT (3),
        SortOrder INT NOT NULL
            CONSTRAINT DF_RefundReasons_SortOrder DEFAULT (0),
        IsActive BIT NOT NULL
            CONSTRAINT DF_RefundReasons_IsActive DEFAULT (1),
        IsSystem BIT NOT NULL
            CONSTRAINT DF_RefundReasons_IsSystem DEFAULT (0),
        CreatedAt DATETIME2(7) NOT NULL
            CONSTRAINT DF_RefundReasons_CreatedAt DEFAULT GETUTCDATE(),
        CreatedBy UNIQUEIDENTIFIER NULL,
        UpdatedAt DATETIME2(7) NULL,
        UpdatedBy UNIQUEIDENTIFIER NULL,
        TenantId UNIQUEIDENTIFIER NOT NULL
            CONSTRAINT DF_RefundReasons_TenantId DEFAULT ('00000000-0000-0000-0000-000000000001'),
        CONSTRAINT PK_RefundReasons PRIMARY KEY (Id),
        CONSTRAINT FK_RefundReasons_CreatedBy FOREIGN KEY (CreatedBy) REFERENCES dbo.Users (Id),
        CONSTRAINT FK_RefundReasons_UpdatedBy FOREIGN KEY (UpdatedBy) REFERENCES dbo.Users (Id),
        CONSTRAINT FK_RefundReasons_Tenants FOREIGN KEY (TenantId) REFERENCES dbo.Tenants (Id)
    );
END
GO

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'UX_RefundReasons_Name' AND object_id = OBJECT_ID(N'dbo.RefundReasons'))
BEGIN
    CREATE UNIQUE INDEX UX_RefundReasons_Name ON dbo.RefundReasons (TenantId, Name);
END
GO

IF OBJECT_ID(N'dbo.OrderRefunds', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.OrderRefunds
    (
        Id UNIQUEIDENTIFIER NOT NULL
            CONSTRAINT DF_OrderRefunds_Id DEFAULT (NEWID()),
        OrderId UNIQUEIDENTIFIER NOT NULL,
        Kind TINYINT NOT NULL,
        ReasonId INT NULL,
        ReasonName NVARCHAR(80) NOT NULL,
        Note NVARCHAR(500) NULL,
        Amount DECIMAL(18, 2) NULL,
        TipsAmount DECIMAL(18, 2) NULL,
        PaymentMethodId INT NULL,
        LinesNotReturned INT NOT NULL
            CONSTRAINT DF_OrderRefunds_LinesNotReturned DEFAULT (0),
        RequestedBy UNIQUEIDENTIFIER NOT NULL,
        RequestedAt DATETIME2(7) NOT NULL,
        ApprovedBy UNIQUEIDENTIFIER NULL,
        ApprovedAt DATETIME2(7) NULL,
        ApprovalMode TINYINT NOT NULL
            CONSTRAINT DF_OrderRefunds_ApprovalMode DEFAULT (0),
        VoidRequestId UNIQUEIDENTIFIER NULL,
        CreatedAt DATETIME2(7) NOT NULL
            CONSTRAINT DF_OrderRefunds_CreatedAt DEFAULT GETUTCDATE(),
        TenantId UNIQUEIDENTIFIER NOT NULL
            CONSTRAINT DF_OrderRefunds_TenantId DEFAULT ('00000000-0000-0000-0000-000000000001'),
        BranchId UNIQUEIDENTIFIER NOT NULL,
        CONSTRAINT PK_OrderRefunds PRIMARY KEY (Id),
        CONSTRAINT FK_OrderRefunds_Orders FOREIGN KEY (OrderId) REFERENCES dbo.Orders (Id),
        CONSTRAINT FK_OrderRefunds_RefundReasons FOREIGN KEY (ReasonId) REFERENCES dbo.RefundReasons (Id),
        CONSTRAINT FK_OrderRefunds_PaymentMethods FOREIGN KEY (PaymentMethodId) REFERENCES dbo.PaymentMethods (Id),
        CONSTRAINT FK_OrderRefunds_RequestedBy FOREIGN KEY (RequestedBy) REFERENCES dbo.Users (Id),
        CONSTRAINT FK_OrderRefunds_ApprovedBy FOREIGN KEY (ApprovedBy) REFERENCES dbo.Users (Id),
        CONSTRAINT FK_OrderRefunds_Tenants FOREIGN KEY (TenantId) REFERENCES dbo.Tenants (Id),
        CONSTRAINT FK_OrderRefunds_Branches FOREIGN KEY (BranchId) REFERENCES dbo.Branches (Id)
    );
END
GO

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'UX_OrderRefunds_OrderId' AND object_id = OBJECT_ID(N'dbo.OrderRefunds'))
BEGIN
    CREATE UNIQUE INDEX UX_OrderRefunds_OrderId ON dbo.OrderRefunds (OrderId);
END
GO

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'IX_OrderRefunds_TenantId_BranchId_CreatedAt' AND object_id = OBJECT_ID(N'dbo.OrderRefunds'))
BEGIN
    CREATE INDEX IX_OrderRefunds_TenantId_BranchId_CreatedAt ON dbo.OrderRefunds (TenantId, BranchId, CreatedAt);
END
GO

-- Default reasons for every shop that has none yet. A shop that already has reasons is left alone.
INSERT INTO dbo.RefundReasons (Name, RequiresNote, AppliesTo, SortOrder, IsActive, IsSystem, TenantId)
SELECT d.Name, d.RequiresNote, d.AppliesTo, d.SortOrder, 1, d.IsSystem, t.Id
FROM dbo.Tenants t
CROSS JOIN (VALUES
    (N'Wrong order made',             CAST(0 AS BIT), CAST(3 AS TINYINT), 10, CAST(0 AS BIT)),
    (N'Customer changed their mind',  CAST(0 AS BIT), CAST(3 AS TINYINT), 20, CAST(0 AS BIT)),
    (N'Quality or taste complaint',   CAST(0 AS BIT), CAST(2 AS TINYINT), 30, CAST(0 AS BIT)),
    (N'Spilled or dropped',           CAST(0 AS BIT), CAST(3 AS TINYINT), 40, CAST(0 AS BIT)),
    (N'Duplicate or wrong charge',    CAST(0 AS BIT), CAST(2 AS TINYINT), 50, CAST(0 AS BIT)),
    (N'Payment problem',              CAST(0 AS BIT), CAST(2 AS TINYINT), 60, CAST(0 AS BIT)),
    (N'Other',                        CAST(1 AS BIT), CAST(3 AS TINYINT), 90, CAST(1 AS BIT))
) AS d (Name, RequiresNote, AppliesTo, SortOrder, IsSystem)
WHERE NOT EXISTS (SELECT 1 FROM dbo.RefundReasons r WHERE r.TenantId = t.Id);
GO

-- Backfill: one record per order that was already cancelled (3) or refunded (4). Orders an Admin rejected (RejectionReason set)
-- are not voids by a cashier, keep their own reason on the order and get no record. Amount stays NULL on purpose.
INSERT INTO dbo.OrderRefunds
    (OrderId, Kind, ReasonId, ReasonName, Note, Amount, TipsAmount, PaymentMethodId, LinesNotReturned,
     RequestedBy, RequestedAt, ApprovalMode, CreatedAt, TenantId, BranchId)
SELECT o.Id,
       CASE o.StatusId WHEN 4 THEN 2 ELSE 1 END,
       NULL,
       N'Not recorded',
       LEFT(o.Note, 500),
       NULL,
       NULL,
       o.PaymentMethodId,
       0,
       COALESCE(o.UpdatedBy, o.CreatedBy),
       COALESCE(o.UpdatedAt, o.CreatedAt),
       0,
       COALESCE(o.UpdatedAt, o.CreatedAt),
       o.TenantId,
       o.BranchId
FROM dbo.Orders o
WHERE o.StatusId IN (3, 4)
  AND o.RejectionReason IS NULL
  AND NOT EXISTS (SELECT 1 FROM dbo.OrderRefunds x WHERE x.OrderId = o.Id);
GO

IF OBJECT_ID(N'dbo.RolePermissions', N'U') IS NOT NULL
   AND NOT EXISTS (SELECT 1 FROM dbo.PlatformAuditLog WHERE Action = 'RefundReasonRoleCopy')
BEGIN
    INSERT INTO dbo.RolePermissions (RoleId, PermissionKey)
    SELECT rp.RoleId, N'refundreasons.read'
    FROM dbo.RolePermissions rp
    INNER JOIN dbo.UserRoles r ON r.Id = rp.RoleId
    WHERE rp.PermissionKey = N'orders.write'
      AND r.TenantId IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM dbo.RolePermissions x WHERE x.RoleId = rp.RoleId AND x.PermissionKey = N'refundreasons.read');

    INSERT INTO dbo.RolePermissions (RoleId, PermissionKey)
    SELECT rp.RoleId, N'refundreasons.manage'
    FROM dbo.RolePermissions rp
    INNER JOIN dbo.UserRoles r ON r.Id = rp.RoleId
    WHERE rp.PermissionKey = N'wastereasons.manage'
      AND r.TenantId IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM dbo.RolePermissions x WHERE x.RoleId = rp.RoleId AND x.PermissionKey = N'refundreasons.manage');

    INSERT INTO dbo.RolePermissions (RoleId, PermissionKey)
    SELECT rp.RoleId, N'refundreasons.read'
    FROM dbo.RolePermissions rp
    INNER JOIN dbo.UserRoles r ON r.Id = rp.RoleId
    WHERE rp.PermissionKey = N'refundreasons.manage'
      AND r.TenantId IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM dbo.RolePermissions x WHERE x.RoleId = rp.RoleId AND x.PermissionKey = N'refundreasons.read');

    INSERT INTO dbo.PlatformAuditLog (Username, Action, Details)
    VALUES ('script', 'RefundReasonRoleCopy',
            N'20270107_add_refund_reasons_and_order_refunds.sql: custom roles with orders.write got refundreasons.read, custom roles with wastereasons.manage got refundreasons.manage');
END
GO
