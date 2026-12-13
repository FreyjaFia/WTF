SET QUOTED_IDENTIFIER ON;
SET ANSI_NULLS ON;
SET NOCOUNT ON;
SET XACT_ABORT ON;
GO

-- Release B onboarding: Products.TemplateKey marks a product that came from the coffee shop starter menu (for example
-- 'coffee.latte'), so applying the starter twice matches instead of duplicating, and the shop can tell starter products that
-- still wait for "Publish menu" from products it made itself. NULL for every product a person created.
-- Safe to run twice. Never changes an existing row.

IF COL_LENGTH(N'dbo.Products', N'TemplateKey') IS NULL
BEGIN
    ALTER TABLE dbo.Products ADD TemplateKey NVARCHAR(50) NULL;
END
GO

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'UX_Products_TemplateKey' AND object_id = OBJECT_ID(N'dbo.Products'))
BEGIN
    EXEC(N'CREATE UNIQUE INDEX UX_Products_TemplateKey ON dbo.Products (TenantId, TemplateKey) WHERE TemplateKey IS NOT NULL;');
END
GO
