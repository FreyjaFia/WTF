SET QUOTED_IDENTIFIER ON;
SET ANSI_NULLS ON;
SET NOCOUNT ON;
SET XACT_ABORT ON;
GO

-- White labeling and brand colours (Release B, see docs/roadmap/whitelabeling.md).
--   TenantSettings.PrimaryColor     - now optional. NULL means "no custom colour": the app uses the style's own accent
--                                     (green in Default, terracotta in Cafe). The column default (#6f4e37, a brown that matched
--                                     no style) is dropped so a new shop starts with NULL.
--   TenantSettings.AccentColor      - optional second colour for small highlights.
--   TenantSettings.ThemeBase        - the style a new device opens in: 'light' (Default) or 'cafe'.
--   TenantSettings.LoginHeadline    - short line on the login page (Brand look plan feature).
--   TenantSettings.FooterText       - short line under the login form (Brand look plan feature).
--   TenantSettings.WebsiteUrl       - optional link behind the logo on the login page and the customer page.
--   TenantSettings.BrandVersion     - goes up on every brand save, so caches can tell a stale brand from a fresh one.
--   Shops that still hold exactly #6f4e37 get NULL, once (PlatformAuditLog 'BrandDefaultColourCleared'). A shop that picked
--   brown on purpose can set it again.
--   Plans.Features                  - Pro and Business get 'branding', Business also gets 'whitelabel', once (PlatformAuditLog
--                                     'BrandingPlanFeatures'), so a later plan edit on the platform page is never overwritten.
-- Safe to run twice. Never overwrites shop data except the one-time brown clean-up. Run it right before the API deploy.

IF EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.TenantSettings') AND name = N'PrimaryColor' AND is_nullable = 0)
BEGIN
    IF EXISTS (SELECT 1 FROM sys.default_constraints WHERE name = N'DF_TenantSettings_PrimaryColor')
    BEGIN
        ALTER TABLE dbo.TenantSettings DROP CONSTRAINT DF_TenantSettings_PrimaryColor;
    END

    ALTER TABLE dbo.TenantSettings ALTER COLUMN PrimaryColor VARCHAR(9) NULL;
END
GO

IF EXISTS (SELECT 1 FROM sys.default_constraints WHERE name = N'DF_TenantSettings_PrimaryColor')
BEGIN
    ALTER TABLE dbo.TenantSettings DROP CONSTRAINT DF_TenantSettings_PrimaryColor;
END
GO

IF COL_LENGTH(N'dbo.TenantSettings', N'AccentColor') IS NULL
BEGIN
    ALTER TABLE dbo.TenantSettings ADD AccentColor VARCHAR(9) NULL;
END
GO

IF COL_LENGTH(N'dbo.TenantSettings', N'ThemeBase') IS NULL
BEGIN
    ALTER TABLE dbo.TenantSettings ADD ThemeBase VARCHAR(10) NOT NULL
        CONSTRAINT DF_TenantSettings_ThemeBase DEFAULT ('light');
END
GO

IF NOT EXISTS (SELECT 1 FROM sys.check_constraints WHERE name = N'CK_TenantSettings_ThemeBase')
BEGIN
    ALTER TABLE dbo.TenantSettings ADD CONSTRAINT CK_TenantSettings_ThemeBase CHECK (ThemeBase IN ('light', 'cafe'));
END
GO

IF COL_LENGTH(N'dbo.TenantSettings', N'LoginHeadline') IS NULL
BEGIN
    ALTER TABLE dbo.TenantSettings ADD LoginHeadline NVARCHAR(120) NULL;
END
GO

IF COL_LENGTH(N'dbo.TenantSettings', N'FooterText') IS NULL
BEGIN
    ALTER TABLE dbo.TenantSettings ADD FooterText NVARCHAR(200) NULL;
END
GO

IF COL_LENGTH(N'dbo.TenantSettings', N'WebsiteUrl') IS NULL
BEGIN
    ALTER TABLE dbo.TenantSettings ADD WebsiteUrl NVARCHAR(300) NULL;
END
GO

IF COL_LENGTH(N'dbo.TenantSettings', N'BrandVersion') IS NULL
BEGIN
    ALTER TABLE dbo.TenantSettings ADD BrandVersion INT NOT NULL
        CONSTRAINT DF_TenantSettings_BrandVersion DEFAULT (1);
END
GO

IF NOT EXISTS (SELECT 1 FROM dbo.PlatformAuditLog WHERE Action = 'BrandDefaultColourCleared')
BEGIN
    EXEC (N'UPDATE dbo.TenantSettings SET PrimaryColor = NULL WHERE PrimaryColor = ''#6f4e37''');

    INSERT INTO dbo.PlatformAuditLog (Username, Action, Details)
    VALUES ('script', 'BrandDefaultColourCleared', N'20270111_add_whitelabel_brand.sql: shops still on the old default brown now follow their style colour');
END
GO

IF NOT EXISTS (SELECT 1 FROM dbo.PlatformAuditLog WHERE Action = 'BrandingPlanFeatures')
BEGIN
    UPDATE dbo.Plans
    SET Features = CASE WHEN Features IS NULL OR LTRIM(RTRIM(Features)) = '' THEN 'branding' ELSE Features + ',branding' END
    WHERE Code IN ('pro', 'business')
      AND (Features IS NULL OR ',' + REPLACE(Features, ' ', '') + ',' NOT LIKE '%,branding,%');

    UPDATE dbo.Plans
    SET Features = CASE WHEN Features IS NULL OR LTRIM(RTRIM(Features)) = '' THEN 'whitelabel' ELSE Features + ',whitelabel' END
    WHERE Code = 'business'
      AND (Features IS NULL OR ',' + REPLACE(Features, ' ', '') + ',' NOT LIKE '%,whitelabel,%');

    INSERT INTO dbo.PlatformAuditLog (Username, Action, Details)
    VALUES ('script', 'BrandingPlanFeatures', N'20270111_add_whitelabel_brand.sql: Pro and Business got branding, Business also got whitelabel');
END
GO
