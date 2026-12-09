SET QUOTED_IDENTIFIER ON;
SET ANSI_NULLS ON;
SET NOCOUNT ON;
SET XACT_ABORT ON;
GO

-- Release A2: manager approval for cancels and refunds (see docs/roadmap/release-a-security.md).
--   TenantSettings.VoidApprovalMode        - 0 off (today's behaviour, the default so a deploy changes nothing), 1 refunds need
--                                            approval, 2 refunds and cancels need approval.
--   TenantSettings.VoidRequestExpiryMinutes - how long a request waits for a manager (default 720 = 12 hours).
--   VoidRequests                            - a cashier's request to cancel or refund an order, waiting for a manager.
--                                            Status 0 open, 1 approved, 2 rejected, 3 cancelled, 4 expired, 5 stale.
--                                            One open request per order (filtered unique index). OrderTotal and OrderUpdatedAt
--                                            are snapshots, so a request for an order that changed meanwhile can be refused.
--   OrderRefunds.VoidRequestId              - gets its foreign key (the column came with 20270107).
--   Permissions                             - orders.void.direct and orders.void.approve. Built-in roles get them from code
--                                            (Owner, Admin). Custom roles that hold orders.override get both, once only
--                                            (PlatformAuditLog 'VoidApprovalRoleGrant', one row per shop and one summary row),
--                                            so a later run does not give back what a shop removed.
-- Safe to run twice. Never changes an existing row except to add the two grants once.

IF COL_LENGTH(N'dbo.TenantSettings', N'VoidApprovalMode') IS NULL
BEGIN
    ALTER TABLE dbo.TenantSettings ADD VoidApprovalMode TINYINT NOT NULL
        CONSTRAINT DF_TenantSettings_VoidApprovalMode DEFAULT (0);
END
GO

IF COL_LENGTH(N'dbo.TenantSettings', N'VoidRequestExpiryMinutes') IS NULL
BEGIN
    ALTER TABLE dbo.TenantSettings ADD VoidRequestExpiryMinutes INT NOT NULL
        CONSTRAINT DF_TenantSettings_VoidRequestExpiryMinutes DEFAULT (720);
END
GO

IF OBJECT_ID(N'dbo.VoidRequests', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.VoidRequests
    (
        Id UNIQUEIDENTIFIER NOT NULL
            CONSTRAINT DF_VoidRequests_Id DEFAULT (NEWID()),
        OrderId UNIQUEIDENTIFIER NOT NULL,
        Kind TINYINT NOT NULL,
        ReasonId INT NULL,
        ReasonName NVARCHAR(80) NOT NULL,
        Note NVARCHAR(500) NULL,
        NotReturnedLineIds NVARCHAR(MAX) NULL,
        OrderTotal DECIMAL(18, 2) NOT NULL,
        OrderUpdatedAt DATETIME2(7) NULL,
        Status TINYINT NOT NULL,
        RequestedBy UNIQUEIDENTIFIER NOT NULL,
        RequestedAt DATETIME2(7) NOT NULL,
        DecidedBy UNIQUEIDENTIFIER NULL,
        DecidedAt DATETIME2(7) NULL,
        DecisionNote NVARCHAR(200) NULL,
        ExpiresAt DATETIME2(7) NOT NULL,
        TenantId UNIQUEIDENTIFIER NOT NULL
            CONSTRAINT DF_VoidRequests_TenantId DEFAULT ('00000000-0000-0000-0000-000000000001'),
        BranchId UNIQUEIDENTIFIER NOT NULL,
        CONSTRAINT PK_VoidRequests PRIMARY KEY (Id),
        CONSTRAINT FK_VoidRequests_Orders FOREIGN KEY (OrderId) REFERENCES dbo.Orders (Id),
        CONSTRAINT FK_VoidRequests_RefundReasons FOREIGN KEY (ReasonId) REFERENCES dbo.RefundReasons (Id),
        CONSTRAINT FK_VoidRequests_RequestedBy FOREIGN KEY (RequestedBy) REFERENCES dbo.Users (Id),
        CONSTRAINT FK_VoidRequests_DecidedBy FOREIGN KEY (DecidedBy) REFERENCES dbo.Users (Id),
        CONSTRAINT FK_VoidRequests_Tenants FOREIGN KEY (TenantId) REFERENCES dbo.Tenants (Id),
        CONSTRAINT FK_VoidRequests_Branches FOREIGN KEY (BranchId) REFERENCES dbo.Branches (Id)
    );
END
GO

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'UX_VoidRequests_OpenOrder' AND object_id = OBJECT_ID(N'dbo.VoidRequests'))
BEGIN
    CREATE UNIQUE INDEX UX_VoidRequests_OpenOrder ON dbo.VoidRequests (OrderId) WHERE Status = 0;
END
GO

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'IX_VoidRequests_TenantId_BranchId_Status_RequestedAt' AND object_id = OBJECT_ID(N'dbo.VoidRequests'))
BEGIN
    CREATE INDEX IX_VoidRequests_TenantId_BranchId_Status_RequestedAt ON dbo.VoidRequests (TenantId, BranchId, Status, RequestedAt);
END
GO

IF NOT EXISTS (SELECT 1 FROM sys.foreign_keys WHERE name = N'FK_OrderRefunds_VoidRequests')
BEGIN
    ALTER TABLE dbo.OrderRefunds ADD CONSTRAINT FK_OrderRefunds_VoidRequests
        FOREIGN KEY (VoidRequestId) REFERENCES dbo.VoidRequests (Id);
END
GO

IF OBJECT_ID(N'dbo.RolePermissions', N'U') IS NOT NULL
   AND NOT EXISTS (SELECT 1 FROM dbo.PlatformAuditLog WHERE Action = 'VoidApprovalRoleGrant')
BEGIN
    BEGIN TRAN;

    -- One audit row per shop that has a custom role getting the grants, so the owner can see what changed.
    INSERT INTO dbo.PlatformAuditLog (Username, Action, TenantId, Details)
    SELECT 'script', 'VoidApprovalRoleGrant', r.TenantId,
           LEFT(N'Custom role "' + r.Name + N'" (id ' + CAST(r.Id AS NVARCHAR(20))
                + N') holds orders.override, so it got orders.void.direct and orders.void.approve.', 2000)
    FROM dbo.UserRoles r
    WHERE r.TenantId IS NOT NULL
      AND r.IsSystem = 0
      AND EXISTS (SELECT 1 FROM dbo.RolePermissions p WHERE p.RoleId = r.Id AND p.PermissionKey = N'orders.override');

    INSERT INTO dbo.RolePermissions (RoleId, PermissionKey)
    SELECT p.RoleId, k.PermissionKey
    FROM dbo.RolePermissions p
    INNER JOIN dbo.UserRoles r ON r.Id = p.RoleId
    CROSS JOIN (VALUES (N'orders.void.direct'), (N'orders.void.approve')) AS k (PermissionKey)
    WHERE p.PermissionKey = N'orders.override'
      AND r.TenantId IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM dbo.RolePermissions x WHERE x.RoleId = p.RoleId AND x.PermissionKey = k.PermissionKey);

    INSERT INTO dbo.PlatformAuditLog (Username, Action, Details)
    VALUES ('script', 'VoidApprovalRoleGrant',
            N'20270108_add_void_approval.sql: custom roles with orders.override got orders.void.direct and orders.void.approve');

    COMMIT;
END
GO
