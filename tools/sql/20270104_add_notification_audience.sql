SET QUOTED_IDENTIFIER ON;
SET ANSI_NULLS ON;
SET NOCOUNT ON;
SET XACT_ABORT ON;
GO

-- Permission-based notifications and kitchen alerts (docs/roadmap/kitchen-notifications.md). Run after 20270103.
--   1. TenantSettings.KitchenAlertsEnabled - "Send kitchen alerts to devices": new tickets and Ready push to devices. On by
--      default; it only matters while the shop uses the kitchen board.
--   2. TenantSettings.KitchenPushChanges   - "Also push ticket changes": changed, added and stop-making tickets also push.
--      Off by default (those stay on the board only).
--   3. UserNotificationMutes               - one row per person and notification group they muted (orders, chat, kitchen,
--      stock). A muted group stops the device push only; the bell list still saves what it saved before.
-- No backfill: nobody has a mute, and every shop keeps alerts on. Safe to run twice.

IF COL_LENGTH(N'dbo.TenantSettings', N'KitchenAlertsEnabled') IS NULL
BEGIN
    ALTER TABLE dbo.TenantSettings ADD KitchenAlertsEnabled BIT NOT NULL CONSTRAINT DF_TenantSettings_KitchenAlertsEnabled DEFAULT (1);
END
GO

IF COL_LENGTH(N'dbo.TenantSettings', N'KitchenPushChanges') IS NULL
BEGIN
    ALTER TABLE dbo.TenantSettings ADD KitchenPushChanges BIT NOT NULL CONSTRAINT DF_TenantSettings_KitchenPushChanges DEFAULT (0);
END
GO

IF OBJECT_ID(N'dbo.UserNotificationMutes', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.UserNotificationMutes
    (
        UserId UNIQUEIDENTIFIER NOT NULL,
        GroupKey VARCHAR(20) NOT NULL,
        TenantId UNIQUEIDENTIFIER NOT NULL,
        CreatedAt DATETIME2 NOT NULL CONSTRAINT DF_UserNotificationMutes_CreatedAt DEFAULT (SYSUTCDATETIME()),
        CONSTRAINT PK_UserNotificationMutes PRIMARY KEY (UserId, GroupKey),
        CONSTRAINT FK_UserNotificationMutes_Users FOREIGN KEY (UserId) REFERENCES dbo.Users (Id),
        CONSTRAINT FK_UserNotificationMutes_Tenants FOREIGN KEY (TenantId) REFERENCES dbo.Tenants (Id)
    );
END
GO
