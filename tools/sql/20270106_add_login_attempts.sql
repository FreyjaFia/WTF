SET QUOTED_IDENTIFIER ON;
SET ANSI_NULLS ON;
SET NOCOUNT ON;
SET XACT_ABORT ON;
GO

-- Login lockout (docs/roadmap/release-a-security.md, slice A1). Run after 20270105.
--   dbo.LoginAttempts - every sign-in try, by the typed username (also names that do not exist), so five wrong passwords
--   lock a name for 15 minutes and the lock survives an app restart. Not shop data: a login happens before the shop is known,
--   so the table has no tenant filter (like dbo.PlatformAdmins). Rows older than 30 days are deleted by the API.
--   ClearedAt is set when an admin unlocks the person: failures before it no longer count. Safe to run twice.

IF OBJECT_ID(N'dbo.LoginAttempts', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.LoginAttempts
    (
        Id           BIGINT IDENTITY(1,1) NOT NULL,
        UsernameKey  NVARCHAR(50)         NOT NULL,
        IpAddress    NVARCHAR(45)         NULL,
        AttemptedAt  DATETIME2(7)         NOT NULL CONSTRAINT DF_LoginAttempts_AttemptedAt DEFAULT (SYSUTCDATETIME()),
        Succeeded    BIT                  NOT NULL CONSTRAINT DF_LoginAttempts_Succeeded DEFAULT (0),
        UserId       UNIQUEIDENTIFIER     NULL,
        ClearedAt    DATETIME2(7)         NULL,
        CONSTRAINT PK_LoginAttempts PRIMARY KEY CLUSTERED (Id)
    );
END
GO

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'IX_LoginAttempts_UsernameKey_AttemptedAt' AND object_id = OBJECT_ID(N'dbo.LoginAttempts'))
BEGIN
    CREATE NONCLUSTERED INDEX IX_LoginAttempts_UsernameKey_AttemptedAt ON dbo.LoginAttempts (UsernameKey, AttemptedAt);
END
GO

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'IX_LoginAttempts_IpAddress_AttemptedAt' AND object_id = OBJECT_ID(N'dbo.LoginAttempts'))
BEGIN
    CREATE NONCLUSTERED INDEX IX_LoginAttempts_IpAddress_AttemptedAt ON dbo.LoginAttempts (IpAddress, AttemptedAt);
END
GO

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'IX_LoginAttempts_AttemptedAt' AND object_id = OBJECT_ID(N'dbo.LoginAttempts'))
BEGIN
    CREATE NONCLUSTERED INDEX IX_LoginAttempts_AttemptedAt ON dbo.LoginAttempts (AttemptedAt);
END
GO
