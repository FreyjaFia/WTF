SET QUOTED_IDENTIFIER ON;
SET ANSI_NULLS ON;
SET NOCOUNT ON;
SET XACT_ABORT ON;
GO

-- Kitchen speed report (docs/roadmap/kitchen-speed-report.md). Run after 20270104.
--   TenantSettings.KitchenTargetMinutes - the shop's target for an order to be Ready, counted from the moment it is taken.
--   The report shows the share of orders slower than this. 10 minutes until the shop picks its own. Safe to run twice.

IF COL_LENGTH(N'dbo.TenantSettings', N'KitchenTargetMinutes') IS NULL
BEGIN
    ALTER TABLE dbo.TenantSettings ADD KitchenTargetMinutes INT NOT NULL CONSTRAINT DF_TenantSettings_KitchenTargetMinutes DEFAULT (10);
END
GO

IF NOT EXISTS (SELECT 1 FROM sys.check_constraints WHERE name = N'CK_TenantSettings_KitchenTargetMinutes')
BEGIN
    ALTER TABLE dbo.TenantSettings ADD CONSTRAINT CK_TenantSettings_KitchenTargetMinutes CHECK (KitchenTargetMinutes BETWEEN 1 AND 120);
END
GO
