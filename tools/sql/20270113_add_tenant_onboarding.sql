SET QUOTED_IDENTIFIER ON;
SET ANSI_NULLS ON;
SET NOCOUNT ON;
SET XACT_ABORT ON;
GO

-- Release B onboarding (see docs/roadmap/onboarding.md).
--   TenantOnboarding - one row per shop: where the first-run wizard and the "Getting started" checklist stand.
--                      StarterMenu 0 not chosen, 1 blank, 2 coffee shop starter. DismissedSteps is a comma list of skipped
--                      step keys. A shop with NO row counts as finished, so a missing row can never trap a shop in the wizard.
--   OwnerInvites     - the one-time link a new owner opens to choose a password. Only the SHA-256 of the token is stored.
--                      Open = UsedAt and RevokedAt are NULL and ExpiresAt is in the future.
-- Existing shops get a finished row (WizardCompletedAt and DismissedAt set), so nobody sees a wizard they do not need.
-- Safe to run twice. Never changes an existing row.

IF OBJECT_ID(N'dbo.TenantOnboarding', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.TenantOnboarding
    (
        TenantId UNIQUEIDENTIFIER NOT NULL,
        StartedAt DATETIME2(7) NOT NULL
            CONSTRAINT DF_TenantOnboarding_StartedAt DEFAULT (SYSUTCDATETIME()),
        WizardCompletedAt DATETIME2(7) NULL,
        DismissedAt DATETIME2(7) NULL,
        StarterMenu TINYINT NOT NULL
            CONSTRAINT DF_TenantOnboarding_StarterMenu DEFAULT (0),
        DismissedSteps NVARCHAR(200) NULL,
        MenuPublishedAt DATETIME2(7) NULL,
        CONSTRAINT PK_TenantOnboarding PRIMARY KEY (TenantId),
        CONSTRAINT FK_TenantOnboarding_Tenants FOREIGN KEY (TenantId) REFERENCES dbo.Tenants (Id)
    );
END
GO

IF OBJECT_ID(N'dbo.OwnerInvites', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.OwnerInvites
    (
        Id UNIQUEIDENTIFIER NOT NULL
            CONSTRAINT DF_OwnerInvites_Id DEFAULT (NEWID()),
        TenantId UNIQUEIDENTIFIER NOT NULL,
        UserId UNIQUEIDENTIFIER NOT NULL,
        TokenHash CHAR(64) NOT NULL,
        ExpiresAt DATETIME2(7) NOT NULL,
        UsedAt DATETIME2(7) NULL,
        RevokedAt DATETIME2(7) NULL,
        CreatedAt DATETIME2(7) NOT NULL
            CONSTRAINT DF_OwnerInvites_CreatedAt DEFAULT (SYSUTCDATETIME()),
        CONSTRAINT PK_OwnerInvites PRIMARY KEY (Id),
        CONSTRAINT FK_OwnerInvites_Tenants FOREIGN KEY (TenantId) REFERENCES dbo.Tenants (Id),
        CONSTRAINT FK_OwnerInvites_Users FOREIGN KEY (UserId) REFERENCES dbo.Users (Id)
    );
END
GO

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'UX_OwnerInvites_TokenHash' AND object_id = OBJECT_ID(N'dbo.OwnerInvites'))
BEGIN
    CREATE UNIQUE INDEX UX_OwnerInvites_TokenHash ON dbo.OwnerInvites (TokenHash);
END
GO

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'IX_OwnerInvites_TenantId_UserId' AND object_id = OBJECT_ID(N'dbo.OwnerInvites'))
BEGIN
    CREATE INDEX IX_OwnerInvites_TenantId_UserId ON dbo.OwnerInvites (TenantId, UserId);
END
GO

INSERT INTO dbo.TenantOnboarding (TenantId, StartedAt, WizardCompletedAt, DismissedAt, StarterMenu)
SELECT t.Id, t.CreatedAt, SYSUTCDATETIME(), SYSUTCDATETIME(), 0
FROM dbo.Tenants t
WHERE NOT EXISTS (SELECT 1 FROM dbo.TenantOnboarding o WHERE o.TenantId = t.Id);
GO
