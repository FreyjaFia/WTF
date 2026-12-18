SET QUOTED_IDENTIFIER ON;
SET ANSI_NULLS ON;
SET NOCOUNT ON;
SET XACT_ABORT ON;
GO

-- Platform lock on a person (Release A, platform admin lock/unlock). Run after 20270114.
--   dbo.Users.PlatformLockedAt     - set when a platform admin locks the person; the person cannot sign in and any open
--                                    session ends. Separate from IsActive (the shop's own deactivate, which the shop can undo)
--                                    and from the automatic 15 minute lock after wrong passwords (dbo.LoginAttempts).
--   dbo.Users.PlatformLockReason   - why, shown to the platform admin.
-- Safe to run twice. No data is changed.

IF COL_LENGTH(N'dbo.Users', N'PlatformLockedAt') IS NULL
BEGIN
    ALTER TABLE dbo.Users ADD PlatformLockedAt DATETIME2(7) NULL;
END
GO

IF COL_LENGTH(N'dbo.Users', N'PlatformLockReason') IS NULL
BEGIN
    ALTER TABLE dbo.Users ADD PlatformLockReason NVARCHAR(200) NULL;
END
GO
