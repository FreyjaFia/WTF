## White-labeling and Branding (logo, text, colors, app icon) [Phase 2 and 3 built on branch `release-b-whitelabel` (13 Dec 2026), not merged, not deployed]

**Build status (13 Dec 2026).** Built on branch `release-b-whitelabel` (on top of `release-b-foundation`): colour editing with live preview and a
"what will change" list, the derived palette (same maths in C# and TypeScript, shared cases), logo mark in the header, sidebar, login, receipt and
customer page, the two plan features (`branding` for Pro and Business, `whitelabel` for Business), login headline and footer, "Powered by" line,
and the staging demo shops (Kapeng Tagpuan, Hiraya Roasters). SQL `tools/sql/20270111_add_whitelabel_brand.sql` is written but NOT run on any real database;
`TenantSetting.cs` and `WTFDbContext.cs` were edited by hand to match and must be replaced by a laptop `tools\dbsync.bat` run after the script.
Not built yet: security headers and cache rules (phase 1), public brand endpoint and PWA manifest/icons (phase 4), exports file names, push title,
icon upload (phases 4-5), custom domains and branded Android build (7-8), thermal receipt logo (deferred to the ESC/POS build).
Decisions taken in the build are listed in the final report of that thread: primary colour only (accent kept in API and column, no UI), `--brand-on`
picked black or white automatically, try-on of the whole app has no timer, collapsed sidebar shows the logo only, the Look page is separate from the
Branding page.

Goal: a shop sees its own name, logo, colours and wording everywhere a person (staff or customer) can see, and "WTF"
shows up only where we choose (a small "Powered by" line, the platform area, our own shop). Replaces the thin "Phase 2 -
Branding settings" in [multiple-branches-and-tenants](multiple-branches-and-tenants.md) (kept as history).

**Version 2 (this file)** deepens the 6 Dec plan and is checked against the code of `release/release-a` (head `f89b47fc`,
which already has login lockout, refund reasons and void approval). Part of the platform/growth release with pilot
onboarding (Pogi's A-E grouping puts white label in D; the earlier note called it Release B, see question Q1). Nothing is
built. Docs only.

### 1. What exists today (verified on release A)

Built in multi-tenant phase 4 and working end to end: `TenantSettings` (one row per shop) with ShopName, ShortName,
Tagline, LogoUrl, Address, Phone, Email, ReceiptHeader, ReceiptFooter, RegistrationText, PrimaryColor (+ SeniorPwd, VAT,
kitchen and void-approval flags). Code: `Features/Branding/BrandHandlers.cs` (`GET/PUT /api/settings/brand`,
`POST/DELETE /api/settings/brand/logo`, public `GET /api/public/order-links/{token}/brand` returning `PublicBrandDto`),
`WTF.Calculations/Branding/ColorRules.cs` (hex parse, white-text contrast >= 4.5), `BrandService` (Angular), the Shop page
`features/management/brand/brand-page.*`, permission `brand.manage` (feature `core`, Admin role default), audit action
`ShopBrandUpdated`, and the logo upload through the shared `ImageSanitizer` (JPEG/PNG/WebP by magic bytes, 5 MB, 8000 px,
re-encoded so metadata is stripped, SVG refused, tenant-scoped storage `images/{tenantId}/brand/`).

**Gaps confirmed in the audit (these are the work):**

1. The uploaded logo is shown **nowhere** in the app: header and sidebar show text only; login, 404, "link invalid",
   "shop unavailable" and the customer page use the fixed `logo_new.png` with `alt="WTF Logo"`; the receipt hard-codes
   `logoPath` (`order-receipt.ts:58`); the PDF hard-codes `Assets/pdf-logo.jpg` and a green "WTF" box.
2. `PrimaryColor` only sets `--shop-primary` on `<html>`, and **nothing reads that variable** (dead). The real tokens are
   `--brand`, `--brand-hover`, `--brand-ink`, `--brand-ink-hover` (`src/themes.css:35-38`, cafe block in
   `theme-cafe.css`), mapped to Tailwind (`bg-brand`, `text-brand-ink`) and used by `.app-btn-primary` and friends in
   `styles.css`. DaisyUI's own `--color-primary` (light theme, and `cafe` at `theme-cafe.css:~66`) is also fixed.
3. ReceiptHeader, ReceiptFooter and RegistrationText are saved but no receipt shows them; `ReceiptData` has no shop fields.
4. `BrandService.load()` runs only in `layout.ts` after login (no `APP_INITIALIZER`), errors are swallowed, nothing is
   cached, so the login page, offline start-up and the lock screen can never show the shop brand.
5. `index.html` title, `apple-mobile-web-app-title`, the static `manifest.webmanifest` and icons are fixed at build time.
6. The API has **no security headers at all** (no CSP, `nosniff`, HSTS, frame options; only chat images send `nosniff`),
   static images carry no `Cache-Control`, CORS (`AllowUI`) is a fixed origin list, and there is no host-to-shop resolver
   (the only anonymous tenant lookup is the order-link token, `OrderLinkAccess`).
7. PDF accepts only JPEG logos (hand-written `/DCTDecode`); Excel (ClosedXML) embeds no picture; the company name is
   hard-coded in three places (`SimplePdfBuilder`, `SimpleExcelBuilder`, `MonthlyReportWorkbookService`) and file names
   start with `WTF-`.
8. The stale-image cleanup judges "known" files from the `Images` table only (brand is out of scope today, dry run).

### 2. Principles

1. **Runtime first.** Anything a shop can change without us shipping a build is a **tenant setting**. Only what the phone
   OS or an app store fixes at install time (launcher name/icon, splash, package id, push project, update source) is
   **per build**.
2. **One source of truth.** One brand object, served by one API, read by one Angular service, applied in one place
   (`BrandService.apply`). No component reads `LogoUrl` or a colour on its own.
3. **Fail closed, look neutral.** If the shop is unknown or the brand fails to load, show the neutral product brand,
   never another shop's, never a broken image.
4. **No new freedom that can break the app.** No custom CSS, no custom HTML, no SVG, no scripts. Only: text, a few
   validated URLs, two colours, three small raster images.
5. **Offline works.** The last good brand is cached on the device and used for start-up, the lock screen and receipts.
6. **Cheap by default.** Brand data is tiny and cached; images are resized once on upload, served with long cache
   headers; nothing is generated on every request.

Level legend used in the inventory: **T** per tenant at runtime, **B** per build, **P** product/platform (stays WTF or the
neutral product name), **I** internal, invisible, leave.

### 3. Inventory: every WTF-specific location

Legend for the "Level" column: **T** = per tenant at runtime (a setting), **B** = per build (white-label APK/PWA
build only), **P** = product/platform (stays WTF, or one neutral product name), **I** = internal, invisible, leave.

#### 3.1 Web app (src/wtf-pos)

| Where | What says WTF | Level | Fix |
| ----- | ------------- | ----- | --- |
| `src/index.html` | `<title>WTF POS`, `apple-mobile-web-app-title`, `theme-color`, static icon links (`assets/images/icon-192.png?v=3`, apple-touch-icon) | T | Set title/meta/icons at start-up from the brand (runtime `<link>` swap); neutral default until it loads |
| `public/manifest.webmanifest` | name, short_name "WTF POS", description "Point of sale for WTF.", theme/background colors, 4 icon files | T | Serve a dynamic manifest from the API (`/api/public/brand/manifest.webmanifest`, per host/shop), icons generated from the shop icon |
| `assets/images/` | `logo_new.png`, `logo_new_whitebg.png`, `favicon.png`, `icon-192/512(-maskable)`, `apple-touch-icon`; `public/favicon.ico` | P default, T override | Stay as the default brand; shop uploads override |
| `features/login/login.html` | `<h1>Sign in to WTF POS`, logo `alt="WTF Logo"`, footer "© year Wake.Taste.Focus by Faith All rights reserved." | T | Brand-aware (see 4.3); footer uses shop name |
| `features/not-found`, `public-order/link-invalid`, `public-order/shop-unavailable`, `public-order/public-order.html` | `logo_new.png`, `alt="WTF Logo"` | T | Use the shop logo (customer page already knows the shop) |
| `core/services/brand.service.ts` | `DEFAULT_SHOP_NAME = 'WTF'`, title `"{shop} POS"` | P | Default comes from one product-name constant |
| `shared/components/header`, `sidebar`, `layout` | show name only, no logo | T | Show the logo mark next to the name |
| `shared/components/order-receipt` | `alt="WTF"`, `logo_new` fetched to a data URI, no header/footer text; downloads `WTF-Order-{n}.png` | T | Receipt logo + ReceiptHeader/Footer/Registration; file name `{shop-slug}-Order-n` |
| `core/services/push-notification.service.ts:341`, `public/firebase-messaging-sw.js` | fallback title `'WTF POS'`, icon `icon-192.png` | T | Fallback = shop name; icon from the payload |
| `core/services/image-download.service.ts` | gallery album `'WTF POS'` | T | Shop name |
| Report/audit download names in `reports.ts`, `audit-logs.ts` | `WTF-Monthly-Reports-…`, `WTF-Audit-Logs-…`, `WTF-{name}-…` | T | `{shop-slug}-…` (server and client names must stay equal) |
| `core/theme/themes.ts`, `src/theme-cafe.css`, `theme-styles.css` | style ids `light` (black #000000, was green #047857) and `cafe` (terracotta #b4532a); CSS selectors `img[alt='WTF Logo']` | T | Tenant colour feeds the style (see 4.4); replace the alt-based CSS selectors with a class |
| localStorage / key names `wtf-theme`, `wtf-plan-snapshot`, `wtf-subscription-*`, `wtf-device-*`, `wtf-offline-counter`, `wtf.kitchen.*`, `wtf.public-cart.*`, `wtf-refresh` | internal | I | Leave (renaming logs people out and loses offline queue) |
| `environments/*.ts` | `githubRepoOwner/Name` (FreyjaFia/WTF, used by the in-app update check), Firebase `wtf-pos` project, `wtfbyfaith(-staging).runasp.net` | P / B | Leave for the shared app; per-build for a branded app (see 5) |
| `package.json` name `wtf-pos`, `angular.json` project `wtf-pos` | internal | I | Leave |
| Platform area (`platform-shell.html` "WTF") | our admin tool | P | Stays WTF (or the neutral product name) |

#### 3.2 API (src/WTF.Api, WTF.Domain)

| Where | What | Level | Fix |
| ----- | ---- | ----- | --- |
| `Features/Branding/BrandHandlers.cs` | fallback `"WTF"` (3 places), default colour | P | One `ProductBrand` default |
| `Endpoints/SimplePdfBuilder.cs` | `CompanyName = "Wake.Taste.Focus by Faith"`, draws the text "WTF" in a logo box (line ~372) | T | Shop name + draw the shop logo image |
| `Endpoints/SimpleExcelBuilder.cs`, `Features/Reports/MonthlyReportWorkbookService.cs` | `CompanyName`, `FileNameFormat "WTF-Monthly-Reports-…"` | T | Shop name; file name from the shop slug |
| `AuditEndpoints.cs`, `ReportEndpoints.cs` | file names `WTF-Audit-Logs-…`, `WTF-{report}-…` | T | Same helper as the client |
| `EndpointRegistration.cs` | `GET /api` returns "Welcome to the WTF API!" | P | Neutral text |
| Push / bell text (`PushNotificationService`, `KitchenAlertRules`, `StockAlertService`, `SubscriptionReminderScheduler`) | titles are built from order numbers and item names; no "WTF" found in the strings, but the client fallback above applies | T | Add the shop name to the payload `data` so the client can show it; a test greps for "WTF" in notification text |
| Email | none sent today (no SMTP code) | T (future) | Rule: any future email template takes name/logo/colour from the brand |
| OpenAPI (`AddOpenApi`, dev only) | no title set | I | Leave |
| `CreateTenantHandler.cs` reserved slugs include `wtf`; `TenantDefaults.DefaultTenantSlug = "wtf"` | our own shop | P | Keep (slug of the first shop) |
| `Program.cs` CORS hosts `wtfbyfaith(.staging).runasp.net` | deploy hosts | P | Add custom domains from `TenantDomains` later |
| Blob containers `wtf-images`, `wtf-chat-images`, `wtf-reports`, `wtf-tenant-catalog-copy` lock, log file `wtf-api-`, namespaces `WTF.*`, project and solution names, DB name `WTF`, connection key `WtfDb` | internal | I | Leave |
| `/api/settings/brand/logo` | stored by `TenantImageStorage` under `images/{tenantId}/brand/logo_{guid}.png` (already tenant-scoped; verified on release A) | T | Keep the path. Gap is only the stale-image cleanup: its "known" list reads the `Images` table, so `brand` must never be added to `Categories` until logo and icon URLs join the known set (see 5.5) |

#### 3.3 Android (src/wtf-pos/android, capacitor.config.ts)

| Where | What | Level | Fix |
| ----- | ---- | ----- | --- |
| `capacitor.config.ts` | `appId com.wtf.pos`, `appName WTF POS` | B | Shared app keeps it (decided 10 Nov: keep `com.wtf.pos`) |
| `res/values/strings.xml` | `app_name`, `title_activity_main` "WTF POS"; package and URL scheme | B | Per-build |
| `res/mipmap-*` (launcher, round, foreground, background, monochrome), `res/drawable/splash_icon.xml`, `splash_logo.xml`, `logo_wtf_splash.png`, `resources/icon*.png`, `splash*.png` | icons and splash | B | Per-build, generated with `@capacitor/assets` from a brand folder |
| `build.gradle` | `applicationId`, flavors `dev`/`staging`/`production`, `.dev` and `.staging` package suffixes | B | Add a `brand` flavor dimension only when a branded build is sold |
| `src/*/google-services.json`, `agconnect-services.json` | Firebase / Huawei push bound to package name | B | One entry per package in the same Firebase project; Huawei needs its own app per package |
| Java package `com.wtf.pos` (`MainActivity`, `HuaweiPushService`, plugin) | internal | I | Leave (changing it breaks push and updates) |
| `network_security_config.xml` | allowed hosts `wtfbyfaith*.runasp.net` | B | Add the custom domain per build |
| `UpdateService` (GitHub Releases of FreyjaFia/WTF) | update source | B | Per-store release source or none for a branded build |
| Keystore `wtf-pos-release.keystore` | signing | B | A branded build needs its own keystore (the store's, so they own their listing) |

#### 3.4 Deploy, staging, tests, docs, repo

| Where | What | Level | Fix |
| ----- | ---- | ----- | --- |
| `.github/workflows/main.yml` | job names, artifact names, APK name | I | Leave; add a manual "Branded APK" workflow later |
| `src/WTF.StagingSeed` | demo shops: the main shop and "Starter Demo Cafe" (slug `starter-demo`) | T | Seed brand data on the demo shops (see 7) |
| `src/wtf-e2e`, `WTF.E2E.Database`, `WTF.Tests` | tests named `wtf`, `WTF_Test_*` DBs, asserts on text "WTF" in places | I | Update only the assertions that check visible brand text |
| `docs/*`, `CLAUDE.md`, `.github/copilot-instructions.md`, `README.md`, `app_offline.htm` | project name "WTF (Wake. Taste. Focus)" | P | Leave; `app_offline.htm` (maintenance page) gets the neutral product name |
| Repo `FreyjaFia/WTF`, domains `wtfbyfaith.runasp.net` | hosting | P | Leave; custom domains are a separate phase |


### 4. Plans and gating

Today the Shop page and all brand routes are **core** (every plan): name, logo, contact lines and receipt text are the
shop's own data and customers see them. Add two plan features in `WTF.Calculations/Subscriptions/PlanFeatures.cs`
(const + `Catalog` entry + `Needs`), with texts in `PlanFeatureCatalog.Texts` (a missing text throws at start-up, so a
test covers it):

| Key | Label | Needs | What it unlocks | Default plans |
| --- | ----- | ----- | --------------- | ------------- |
| `branding` | Brand look | none | shop colour drives the app, shop icon (PWA, favicon, home screen), login headline and footer text, default style per shop, receipt logo, branded PDF/Excel header | Pro, Business |
| `whitelabel` | White label | `branding` | hides every "Powered by" line, custom domain (phase 5), branded PWA name on the installed app | Business |

Rules (all decided in one place, `BrandRules`, see 9):
- **Starter** keeps: name, short name, tagline, logo in header/sidebar/login-after-known-shop/customer page, contact
  lines, receipt header/footer/registration, website link. It does **not** get colour, icon, login headline.
- The API enforces the flags (`tenantFeatures.GetAsync(...).Features.Contains(...)`): saving a gated field on a plan
  without it returns 403 with the "Not in your plan" wording; the public brand object simply omits gated values
  (so a downgraded shop looks neutral without us deleting its data).
- The UI hides gated cards and shows the usual "Not in your plan" state (hybrid gating decision). On downgrade the data
  stays in the database; the "Powered by" line returns and colour/icon fall back to defaults.
- Route table tests (`RouteTableTests`, `PlanGatingTests`) are updated for every new route; platform plan editor lists
  both keys automatically from the catalog.
- Grant script uses the one-time `PlatformAuditLog` guard (pattern of `20261210_add_kitchen_board.sql`) so a later plan
  edit on the platform page is never overwritten.
- `ShowPoweredBy` is never stored: `BrandRules.ShowPoweredBy(features)` is `!features.Contains("whitelabel")`.

### 5. Design

#### 5.1 One brand object, two audiences

- **Signed in:** `GET /api/settings/brand` (exists; adds private fields: kitchen, VAT, void settings...).
- **Anonymous:** new `GET /api/public/brand` returns **only** the public look: `shopName, shortName, tagline, logoUrl,
  logoSmallUrl, iconUrl, primaryColor, accentColor, themeBase, loginHeadline, footerText, websiteUrl, address, phone,
  showPoweredBy`. No email, no settings flags, no ids, no plan name. A shared `PublicBrandDto` is extended (not
  duplicated) so the order-link brand endpoint and this one return the same shape.
- Gated fields (4) are filtered **on the server** before the DTO is built.

#### 5.2 Which shop is it? (`BrandResolver`)

Order: (1) custom domain / `{slug}.base-domain` host (phase 5), (2) `?shop={slug}` query, (3) otherwise the product brand.
Rules: slug lookup uses `IgnoreQueryFilters` in exactly one method; unknown, suspended or cancelled shops return the
**same neutral product brand with HTTP 200** (no 404, so slugs cannot be enumerated); only active shops return a look.
The result never contains anything beyond 5.1. Rate limit: new named policy `brand-public` (60/min per IP, scaled by
`RateLimiting:Multiplier` like the others).

#### 5.3 Product brand

`Product:Name` (default `WTF POS`) and `Product:Tagline` in appsettings and one `PRODUCT_NAME` constant in Angular; every
fallback ("WTF" in `BrandHandlers` x3, `DEFAULT_SHOP_NAME`, PDF, Excel, push) uses them. Our own pilot shop is a tenant
named WTF like any other. Platform area stays "WTF".

#### 5.4 Login page

Usernames are global, so the page cannot know the shop before sign-in. Layers, cheapest first:
1. **Remembered shop** on the device (cached brand + `wtf-device-tenant` exists): shows the shop logo/name next time,
   also in the installed PWA and Android.
2. **Shop link** `https://{host}/login?shop={slug}` shown on the Shop page with Copy and a QR (rendered client-side, no
   third-party service).
3. **Subdomain/custom domain** (phase 5).
4. Else the neutral product brand with "Powered by".
Never list shops, never reveal whether a username exists (lockout work in Release A already unified the messages; the
brand fetch must not differ by username). The remembered brand is only applied if the cached shop id equals the last
signed-in shop id of that device.

#### 5.5 Images: logo, icon, receipt logo

Three uploads, all through the existing `ImageSanitizer`, with **new rules objects** (not the 2048 px default):

| Image | Rules | Stored derivatives (made once at upload) |
| ----- | ----- | ---------------------------------------- |
| Logo (wide or square, transparent PNG welcome) | max 2 MB, <= 4000 px side, ForceJpeg=false | 512 px (login, customer, receipt, PDF) and 128 px high (header/sidebar, `srcset` 1x/2x) |
| App icon | PNG/WebP/JPEG, **must be square**, >= 512 px, max 2 MB, safe area explained on the page | 512, 192, maskable 512 (extra padding on shop colour), apple-touch 180, favicon 32/48 |
| Receipt logo (optional) | same as logo; falls back to Logo | 384 px wide (image receipt) |

- File names `logo_{guid}.png`, `icon-512_{guid}.png`...: **new GUID per upload**, so URLs are immutable and can be cached
  for a year; the old files are deleted after the DB row points at the new ones (existing pattern). All derivatives go
  in one `images/{tenantId}/brand/` folder (already tenant-scoped by `TenantImageStorage`).
- Upload and DB update are one logical step: write new files, update row in one `SaveChanges`, delete old files; if the
  save fails, delete the new files (no orphans).
- Stale-image cleanup: before `brand` could ever be added to its categories, brand URLs (logo, icon, derivatives) join
  the "known" set. A test enforces it (cleanup in a test DB with a brand never deletes brand files).
- No SVG (script risk) in v1; the page says "PNG with transparent background works best".
- If a resize derivative fails, the upload fails as a whole with the existing friendly message.
- Quota: one set per shop (replace, not accumulate). Max 3 uploads per shop per minute (reuse `RequestSizeLimit` 6 MB at
  the endpoint, plus the rate limiter) to block abuse.

#### 5.6 Colours: what the owner can edit, and how the app follows (expanded 13 Dec at Pogi's request)

**Current colour scheme (verified in code).** All colour lives in tokens in `src/themes.css` and `theme-cafe.css`; templates
use `bg-brand`, `text-brand-ink`, `bg-ink`, the `gray-*` scale and DaisyUI `--color-primary`.

| Token | Default style | Cafe style | Used for |
| ----- | ------------- | ---------- | -------- |
| `--brand` / `--brand-hover` | black `#000000` / `#262626` (was green) | terracotta `#b4532a` / `#8f3f1d` | primary buttons (`.app-btn-primary`), active tabs/toggles, focus borders (`focus-within:border-brand`) |
| `--brand-ink` / `--brand-ink-hover` | same as brand | `#a14722` / `#7c3517` | brand-coloured **text** and links on the surface (a slightly darker variant so small text passes contrast) |
| DaisyUI `--color-primary` (+ `-content`) | not overridden (DaisyUI light blue-violet) | `#b4532a` / `#fffdf8` | about 110 template uses of `btn-primary`/`text-primary`/`bg-primary`, modals, inputs |
| `--surface`, `gray-*`, `--ink` | white, neutral grays | warm paper grays | backgrounds, text, borders; **not** tenant colours |
| emerald / red / amber scales | success / danger / warning meaning | same meaning | status badges, success toasts (28 files use `emerald-*`, mostly "success" and "paid"); **never tenant colours** |
| Charts | fixed palette (`reports.ts` `DONUT_COLORS`) | same | stays fixed so reports stay readable |

**What the shop's brand colour does today:** the Shop page saves `PrimaryColor` (default `#6f4e37` brown, which matches
neither style), and the app only writes it to `--shop-primary`, which nothing uses. So changing it changes **nothing**.
Plan: make it real, and fix the mismatch (new shops default to the style's own accent, not brown).

**What the owner can edit (decided: two colours, no free-for-all).**

| Setting | Required | Drives | Default |
| ------- | -------- | ------ | ------- |
| **Primary colour** | yes (with `branding`) | buttons, active states, focus rings, links, receipt header band, PDF/Excel header, installed-app theme colour, login button | the chosen style's accent (green or terracotta) |
| **Accent colour** | optional | secondary highlights only: small badges, chart highlight on the customer page, receipt rule lines, selected-row tint stripe | derived from primary (a lighter analogous tint) |
| **Style** (Default / Cafe) | yes | surfaces, grays, fonts, corner radii (the existing look) | Default |
Not editable: surface/background/text colours, status colours, fonts, dark mode (does not exist). Reason: free background
and text colours are where unreadable screens come from; two colours on a fixed neutral base keep every screen safe and
the validation simple.

**Palette generation (one function, `Derive(primary, accent?)`, same in C# and TypeScript, shared cases).** Works in
HSL/OKLCH-style lightness steps (simple, deterministic, no libraries); from the primary it produces:
1. `brand` = primary, **nudged** only if needed (see rules) and the user is told what changed;
2. `brand-hover` = 8% darker; pressed/active = 14% darker;
3. `brand-ink` = the primary adjusted (darker) until it reaches **4.5:1 against the surface** for text and links;
4. `brand-on` (text on a primary button) = white, or near-black if the primary is light (so a yellow primary is allowed);
5. `brand-tint` = very light tint (~92-95% lightness) for selected rows/chips, `brand-tint-ink` readable on that tint;
6. `focus-ring` = primary at the contrast needed (>= 3:1 against the surface and against the button);
7. DaisyUI `--color-primary`, `--color-primary-content`, `--color-secondary` (from accent) mapped from the same values;
8. `theme-color` for the browser/PWA and the manifest.
Written as CSS custom properties on `<html>` by `BrandService.applyPalette`, overriding the style tokens (the style files
keep their own values as the fallback, so removing the shop colour returns the style exactly as today).

**Accessibility rules (hard limits, enforced on the server and the client from one shared case file).**
- Text on primary buttons >= 4.5:1 (auto-picks white or near-black; today only white is allowed, which forbids yellow/orange).
- `brand-ink` on the surface >= 4.5:1; focus ring >= 3:1 (WCAG 1.4.11 non-text contrast); tint text >= 4.5:1.
- Accent: >= 3:1 against the surface when used for any meaningful mark; it is never the only signal.
- Primary must differ enough from the **status colours** (red/amber/green): not an error, only a gentle notice ("This
  looks like our error red. It's allowed, but staff may confuse it with warnings").
- Refuse: invalid hex, colours so close to white (< 1.4:1 against the surface) or pure black that the hover/ring cannot be
  derived. For colours that fail but can be fixed, **suggest the nearest valid colour** with one tap ("Use #9a5b3b").
- Colour-blind safety: buttons never rely on colour alone (labels/icons stay), checked by a simulated protan/deutan
  contrast note on the preview (informational only).

**Preview before saving.** The Shop page keeps edits in the form only; a **live preview** applies the derived palette
**scoped to the preview panel** (CSS variables on the panel element, not on `<html>`), so the real app does not change
until Save. Preview shows: header + logo, a primary button (normal, hover, disabled, focus ring), a link, a selected row, a
badge, a toggle, an input with focus, a customer-page card, and a small receipt header. A "Try on the whole app" button
applies the palette to `<html>` for the current tab only (in memory, for 60 seconds or until Cancel/leaving the page,
never saved), so the owner can click around the real POS first. Both previews use the 200 ms ease-out colour transition.
**Save** validates again on the server, stores the two colours (not the derived values; derivation runs on read so a
palette rule fix improves every shop without a migration), bumps `BrandVersion` and refreshes caches.

**"What will change" list.** Under the preview, a short list names where the colour shows, updated live as colours are picked (for example: "Buttons and the login button", "Active menu item and tabs", "Links and focus rings", "Selected rows and badges", "Receipt header and PDF/Excel header", "Browser and installed-app colour"). Rows appear only for the colours actually changed (accent rows only when an accent is set), and a closing line says what never changes: "Success, error and warning colours, charts and the kitchen board stay the same." It is a real list (screen-reader friendly, `aria-live="polite"` on change), one column at 375, and sits under the preview at every width.

**Reset to default.** Two levels, both with a confirm dialog and an audit row:
(1) *Reset colours*: clears `PrimaryColor`/`AccentColor` (back to the style's own accent) but keeps logo/text;
(2) existing "Remove logo" stays separate. A **Discard changes** button reverts unsaved edits (also asked as
"Discard Changes?" when leaving). The page always shows "Currently using: Default green" or "Custom #xxxxxx".

**Style start** (`ThemeBase`): the Default/Cafe tiles reuse the style switcher tiles; chosen style = what a new device
opens in; users can still switch style personally and the shop colours follow either style.

**Where the colour must apply (checklist for the build, each verified at 375/820/1440).**
Buttons, active menu item and tab underline, focus rings, links, toggles/checkboxes/radios (DaisyUI), selected list
rows, loading spinner, progress bars, badges that are "brand" (not status), modal primary action, login button, sidebar
active indicator, customer link page header and primary actions, receipt/PDF/Excel header, browser `theme-color`, installed
app theme colour, push icon background. Where it must **not** apply: success/danger/warning, charts, order-status colours,
the kitchen board status colours (they carry meaning), the platform admin area.

**Viewports.** Layout of the colour card: 375 = one column, swatch row of 8 suggested colours (scroll-snap, 44 px targets),
hex field and native picker stacked, preview **below** the form with a sticky "Save / Discard" bottom bar (the POS mobile
bar pattern); 820 = two columns, preview to the right, not sticky; 1440 = form left, sticky preview right. The native
colour input opens the OS picker (works on Android/iOS); a hex text field is always available (paste a brand code). The
swatch grid offers 12 curated, pre-validated colours (including both style accents) so most owners never type a hex.
Touch: no hover-only controls; the "Try on the whole app" banner is a slim top bar with Cancel, visible on all widths and
reduced-motion safe.

**Edge cases.** Custom colour + Cafe style (terracotta tints replaced by derived ones; paper grays stay); a very dark
primary (hover must still differ: lighter instead of darker); a very light primary with dark button text; a colour
change while offline (saved on the server only when online, preview works offline); a shop that downgrades (colours kept,
ignored while `branding` is off, banner on the Shop page explains); two staff on the same shop see the new colour at
next load or within the 5-minute brand refresh; platform admin edit applies the same rules and shows the same preview.

#### 5.7 Receipts, exports, notifications

- **Image receipt** (`order-receipt`): `ReceiptData` gets `shop: { name, logoDataUri, address, phone, headerLines,
  footerText, registrationText }`; the logo is turned into a data URI **once** through `ImageCacheService.cacheUrl`
  (the Dexie cache already stores blobs, with ETag revalidation) and the existing `waitForLogoRender` stays. Download
  name `{shop-slug}-Order-{n}.png`. Receipt text is plain text only (line breaks allowed), rendered with text bindings,
  never `innerHTML`.
- **PDF:** `SimplePdfBuilder` takes a `ReportBrand(name, logoJpegBytes)` instead of the constants. The 128/512 px logo is
  flattened onto white and encoded as JPEG with SkiaSharp (already referenced) because the PDF writer supports only
  `/DCTDecode`; without a logo it draws the shop's initials (not "WTF") in a box in the shop colour.
- **Excel:** `SimpleExcelBuilder` and `MonthlyReportWorkbookService` take the same `ReportBrand`; ClosedXML
  `AddPicture` places the logo in A1; the company name and sheet properties come from the shop.
- **File names:** one `ExportNames` rule in `WTF.Calculations` (`slug(shopName)` ASCII, lower case, hyphens, max 40
  chars) mirrored in Angular, cases in `calculation-cases.json`; replaces the `WTF-` prefixes in `ReportEndpoints`,
  `AuditEndpoints`, `MonthlyReportWorkbookService`, `reports.ts`, `audit-logs.ts`. Server and client names must stay equal.
- **Push / bell:** payload `data` carries `shopName` and `iconUrl`; fallback title in `push-notification.service.ts`,
  `firebase-messaging-sw.js` and `HuaweiPushService.java` becomes the cached shop name (default product name).
- **Email:** none today; rule for the future: templates take name/logo/colour from `IBrandProvider`.

#### 5.8 PWA manifest, favicon, page title

- `GET /manifest.webmanifest` (API route, `application/manifest+json`, resolved like 5.2, `Cache-Control: public,
  max-age=3600`, `Vary: Host`) returns name, short_name, theme/background colour and the generated icons. Without
  `branding` it returns the product manifest. `index.html` keeps its static `<link rel="manifest">`; the hosting rewrite
  must send that path to the API (check how the app is served: if the SPA and API share one host this is a route, else
  a build-time fallback; open point Q8).
- At start-up `BrandService.apply` swaps `<link rel=icon>`, `apple-touch-icon`, `theme-color` and
  `apple-mobile-web-app-title`, and sets the title `{shop} POS{env label}`.
- Honest limits (shown on the page): an installed PWA re-reads the manifest only every few days; iOS keeps the home
  screen icon from install time; Android launcher name/icon never changes without a branded build.

#### 5.9 Logo links (carried over from v1, unchanged)

- **In the app** (header on mobile, sidebar on desktop): logo + name is an `<a routerLink>` to the user's home (role
  landing page: POS/Orders for staff, Kitchen for the Kitchen role), `aria-label="{shop name} home"`, visible focus
  ring, 44 px touch target, no reload. Inert on the lock screen. On 404/"not available": link to home, or to login when
  signed out. The unsaved-changes guard still asks "Discard Changes?" when leaving an edit page this way.
- **Login page:** logo links to `WebsiteUrl` in a new tab (`rel="noopener noreferrer"`) only when set; otherwise not a link.
- **Customer page / receipt:** logo links to the website only when set; printed/PNG receipts show text only.
- **`WebsiteUrl`:** optional, `https://` or `http://` only (no `javascript:`/`data:`), max 300, trimmed, host must parse,
  no credentials in the URL, normalised on save, rendered only through `[href]` with Angular sanitising on.

### 6. Security

| # | Risk | Control |
| - | ---- | ------- |
| 1 | Hostile image (decompression bomb, polyglot, EXIF, SVG script) | Existing `ImageSanitizer`: magic bytes, size/pixel limits read from the header before decoding, re-encode (metadata gone), SVG refused. New brand rules are stricter than the default. Derivatives are made from the re-encoded pixels, never from the original |
| 2 | Stored XSS through brand text (name, tagline, headline, footer, receipt text, address) | Text only, length-limited (existing checks + new ones), always bound as text (`{{ }}` / `textContent`), never `innerHTML`/`bypassSecurityTrust*`; PDF/Excel write text through the libraries' escaping; a test inserts `<img onerror>` and `{{7*7}}` in every field and asserts it is shown literally on screen, receipt, PDF text and the manifest JSON |
| 3 | URL injection (`WebsiteUrl`, logo URLs) | `WebsiteUrl` rules in 5.9, validated in `WTF.Calculations`; logo/icon URLs are never accepted from the client (server sets them from storage), so a client cannot point a logo at another origin or another shop |
| 4 | CSS injection through colours | Colours accepted only as `#rrggbb` (existing regex, checked server side again on read), applied with `style.setProperty`, never concatenated into a style string or stylesheet; the manifest builder re-validates before writing JSON |
| 5 | Cross-tenant leak (brand, images, cache) | Signed-in routes use the tenant claim; the public route resolves the shop from the slug/host only and returns only the 5.1 fields; image folder is `images/{tenantId}/brand/`; **cache keys include the shop id** (and the response `Vary: Host`), never shared across shops; e2e test with two shops asserts neither sees the other's strings, files or colours |
| 6 | Shop enumeration through the public brand route | Same neutral 200 response for unknown/suspended/cancelled; rate limit policy; no timing branch worth exploiting (one indexed lookup either way); no list endpoint |
| 7 | Unauthorised edit | Keep `brand.manage` (core) for Basics; new gated fields additionally need the plan feature; Staff roles without the permission see read-only. Platform admin edits keep their existing audited path |
| 8 | Missing security headers (found: none exist) | Add one middleware: `X-Content-Type-Options: nosniff` on all responses (and on static images), `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy` minimal, `X-Frame-Options: DENY` (the app is never framed), HSTS in production only. A `Content-Security-Policy-Report-Only` is shipped first with `img-src 'self' data: blob: https://{blob host}` and `connect-src` for the API/Firebase, tightened to enforcing in a later release after a week of staging. Treated as its own slice because it affects the whole app, not only branding |
| 9 | Upload abuse (disk/CPU) | 6 MB request limit (exists), image size caps, one set per shop (replace), rate limit on the three upload routes, resize runs once with a pixel cap |
| 10 | Audit | Every change writes `ShopBrandUpdated` with before/after of the **changed brand fields** (names and URLs, not binary), new audit lines for icon/receipt logo/colour/website/domain; platform admin edits carry the admin as actor. Never log the uploaded bytes |
| 11 | Custom domain takeover (phase 5) | Domain must be verified (DNS TXT or CNAME to our host) before it resolves; `TenantDomains.Host` globally unique; removing a shop releases its hosts; wildcard/redirect rules reviewed; CORS list built from verified hosts only |
| 12 | Impersonation of another business (phishing with a copied name/logo) | Not preventable technically; terms of use clause (lawyer), platform admin can suspend a shop's brand ("reset to neutral") with one audited action |
| 13 | Clickjacking / mixed content | Frame denial above; all brand URLs are `https` in production (absolute URL builder already uses the request host with forwarded headers) |

### 7. Performance

- **Payload:** public brand JSON is ~1 KB, with `ETag` and `Cache-Control: public, max-age=300, stale-while-revalidate=3600`
  (varies by shop key, never shared across shops). The signed-in call is made once per session and again after a save.
- **No flash of the wrong brand:** the last good public brand is stored in `localStorage` (`wtf-brand-cache`, versioned,
  <= 4 KB, written by `BrandService.apply`). A tiny script in `index.html` (same place as the existing theme script) reads
  it before Angular starts and sets title, theme colour and CSS variables. `APP_INITIALIZER` only awaits the network
  call for at most ~800 ms, then renders with the cache and updates when the call returns (never blocks the login page
  on a slow connection; offline = cache only).
- **Logo bytes:** the 128 px header derivative (with a 2x `srcset`) means the header downloads a few KB, not a 2048 px
  file; the 512 px version serves login/receipt/PDF. Immutable GUID file names with
  `Cache-Control: public, max-age=31536000, immutable` (needs the static-file `OnPrepareResponse` that does not exist yet).
  Images also go through `ImageCacheService` (Dexie, 30-day, ETag) so they work offline and the receipt does not refetch.
- **Colour derivation** is pure arithmetic done once per brand change, not per component; CSS variables mean no restyle
  of components.
- **Manifest/icons** are built once per brand save (icons stored), the manifest route only assembles JSON, cached 1 h.
- **Service worker:** `ngsw-config.json` has no `dataGroups`; add one for `/api/public/brand` (freshness, 5 min, max 5
  entries) so the shell can start offline; logos are not in the SW (Dexie handles them).
- **Database:** brand lookups are one indexed row (`TenantSettings.TenantId`; `TenantDomains.Host` unique index). The
  tenant feature cache (`ITenantFeatures`, 20 s) already covers plan checks; `Forget(tenantId)` after a save (as kitchen does).
- **Budgets to verify in staging:** no extra request on the critical path for a signed-in user, brand JSON < 2 KB, header
  logo < 15 KB, Lighthouse performance on the login page does not drop versus today (measure before/after at 375 and 1440).
- **PDF/Excel:** the logo is decoded once per export, 128 px-class JPEG, so export time is unchanged within noise.

### 8. UI and style specification

All screens follow the existing POS style: shared components and POS classes, 200 ms ease-out transitions, `app-btn`
classes, DaisyUI `card`/`toggle`, sticky Save footer, "Discard Changes?" on back from an edit page, `app-search-input`
where a list needs search. **Every screen is checked at 375, 820 and 1440 and looked at by eye** (not only automated).

**Shop page (Management > Shop > Brand)** grows from one list of fields into cards:
1. *Identity* (Starter+): name, short name, tagline, logo card (preview on white and on the shop colour, replace, remove),
   website.
2. *Contact and receipts* (Starter+): address, phone, email, receipt header/footer/registration with a **live receipt
   preview** (the real `order-receipt` component with sample data).
3. *Look* (`branding`): primary and accent as a new shared **`app-color-field`** (swatch button + hex input + native
   colour input, shows the contrast result and nearest valid colour), style start (Default/Cafe tiles reusing the style
   switcher tiles), app icon card with a square crop-safe-zone illustration, login headline and footer text.
4. *Share* : login link with Copy and QR, "installed app" note with the honest limits from 5.8.
5. *White label* (`whitelabel`): "Show Powered by" is **not** a toggle (it is a plan outcome); this card shows the status,
   and later the domain list (phase 5).
Gated cards show the "Not in your plan" state with the plan name. A **live preview** panel (mini header + primary button +
link + a customer-page card) updates as the colour changes; at 375 it sits below the form, at 820+ to the right (sticky).
The new shared pieces (`app-color-field`, `app-image-upload-card`) are used by the platform admin Brand tab too, so both
screens stay the same.

**App chrome:** header (mobile) and sidebar (desktop) show a 32 px logo mark next to the name (name hidden at 375 if it
would push the profile and branch controls; **known bug to fix first: at 820 a long shop name overlaps the Order Details
title**, seen in Release A tests; truncate with ellipsis and a `title` tooltip, test with a 100-character name).
Long names, tall logos, wide logos and no logo are all test cases (logo box is fixed height, `object-contain`).
**Login:** logo (<= 96 px high), headline, form, footer line, "Powered by WTF POS" (small, muted, only without
`whitelabel`); the Cafe style's centred layout is kept. **Customer page, 404, link-invalid, shop-unavailable:** logo from
the shop where the shop is known, else the product logo. **Receipt:** header block (logo, name, address, phone,
registration), body unchanged, footer text, optional "Powered by" line.
**Accessibility:** logo `alt` = shop name (decorative duplicate next to visible name uses `alt=""`), colour never the
only signal, focus ring colour derived with contrast >= 3 against the surface, the colour field is keyboard operable and
announces the contrast result (`aria-live="polite"`).
**Copy:** friendly, specific error messages like the existing ones ("That colour is too light for white text. Try
#8a5a3c.").

### 9. Code structure and conventions

Follows CLAUDE.md: calculations in one place, both sides tested against `calculation-cases.json`.

- `src/WTF.Calculations/Branding/`: extend `ColorRules` (contrast ratio, `Derive(primary)` returning hover, ink, tint,
  focus ring; `Nearest valid`), add `BrandRules` (`ShowPoweredBy`, `IsGated`, `VisibleFields(features)`), `WebsiteUrlRules`
  (`TryNormalize`), `ExportNames` (`Slug`, `FileName`). Pure code, no EF/HTTP.
- `src/wtf-pos/src/app/shared/calculations/brand-colors.ts` (+ `.spec.ts`), `website-url.ts`, `export-names.ts` mirror them
  with the same cases (new arrays `colorRules`, `brandPalette`, `websiteUrl`, `exportNames`, `poweredBy`); `money`-style
  rule: no colour arithmetic in components.
- API (vertical slices): `Features/Branding/` keeps `BrandHandlers.cs`; new `GetPublicBrandHandler` (by slug/host),
  `UploadBrandIconHandler`, `UploadReceiptLogoHandler`, `BrandResolver`, `BrandAssets` (derivative generation), `ManifestHandler`.
  DTOs in `Features/Branding/DTOs/`. `ReportBrand` record in `Features/Reports`. Endpoints: extend the existing brand group
  and add `/api/public/brand`, `/manifest.webmanifest`. Commands/queries above handlers, explicit access modifiers, braces,
  no summary comments, `dotnet-cs-cleanup` on touched `.cs`.
- Angular: `BrandService` becomes the only brand state (signals: `brand`, `displayName`, `logoSmallUrl`, `iconUrl`,
  `showPoweredBy`) with `applyPalette`, cache read/write, `APP_INITIALIZER` in `app.config.ts`; new shared components
  `app-brand-logo` (logo or initials, size input, link input) and `app-color-field`, `app-image-upload-card`,
  `app-powered-by`. Path aliases, `inject()`, strict types, `protected` template members, `app-brand-logo` replaces every
  `<img alt="WTF Logo">`.
- Constant `PRODUCT_NAME` and its API twin so a rename is a two-line change.
- Strings: new user messages go through `http-error-messages.ts` where they are HTTP errors.
- Docs: this file and `docs/ROADMAP.md` updated in each phase; the "Where WTF may stay" list kept current.


### 10. Data model and SQL (plan only)

One schema script for phases 1-5: `tools/sql/20270109_add_whitelabel_brand.sql` (the number is reserved by date; renumber
at build time if another Release B script lands first, and never edit an old script). Run on the real DB `.\SQLEXPRESS`
first, then `tools\dbsync.bat` (keep the scaffold as generated; only delete true duplicates if the build needs it and say
so; the cloud scaffold is not the source of truth). Header and idempotency exactly like `20270105`-`20270108`
(`IF COL_LENGTH(...) IS NULL`, one `GO` block per column, never overwrites data, nothing dropped).

`dbo.TenantSettings` adds (all nullable unless noted):
- `LogoSmallUrl nvarchar(500)` (128 px header derivative)
- `IconUrl nvarchar(500)` (512 px icon; other sizes are derived from its file name stem and stored beside it)
- `ReceiptLogoUrl nvarchar(500)`
- `AccentColor nvarchar(7)` with a CHECK `LIKE '#[0-9a-f][0-9a-f]...'` (like other constraints in the scripts)
- `ThemeBase nvarchar(10) NOT NULL DEFAULT 'light'` with CHECK in ('light','cafe')
- `LoginHeadline nvarchar(120)`, `FooterText nvarchar(200)`
- `WebsiteUrl nvarchar(300)`
- `BrandVersion int NOT NULL DEFAULT 1` (bumped on every brand save; part of cache keys, the manifest ETag and the
  push payload, so stale caches are detectable)

**Brown clean-up (same script, own guard row `BrandDefaultColourCleared`):** `UPDATE dbo.TenantSettings SET PrimaryColor = NULL WHERE PrimaryColor = N'#6f4e37'`, which needs `PrimaryColor` to allow NULL (make it nullable in the script if it is NOT NULL; the API then treats NULL as "style accent"). A shop that picked brown on purpose can set it again.

Data part, guarded by one `PlatformAuditLog` row (name `BrandingPlanFeatures`, pattern of `20261210`): append `branding`
to Pro and Business and `whitelabel` to Business in `Plans.Features` if missing. Unknown words are dropped by
`PlanFeatures.Normalize`, so running the data part before the API deploy is harmless (still run it right before the API
deploy, as agreed for schema scripts).

Phase 6 script (later, own number): `dbo.TenantDomains(Id, TenantId, Host nvarchar(200) UNIQUE, IsPrimary, Token
nvarchar(64) for DNS proof, VerifiedAt NULL, CreatedAt)`. Tenant-owned (EF filter) except `BrandResolver`, which uses
`IgnoreQueryFilters` in one method. EF entity files are scaffolded; no hand edits to `OnModelCreating`.

Staging reset (`tools/staging/reset_staging_data.sql`): new columns and the new table are wiped with the shop data (they are
tenant rows); `Plans` is on the keep list so the grant survives. No change needed unless a fixed-setup table is added.

### 11. Staging demo data (CLAUDE.md rule: staging must show the feature with real-looking data)

Add to `src/WTF.StagingSeed`, safe to run twice (guard by tenant slug like `SeedStarterShopAsync`), totals via
`WTF.Calculations`, passwords only from `STAGING_SEED_PASSWORD`, no "test/demo/seed" words in names or notes:

| Shop | Plan | Brand data | Shows |
| ---- | ---- | ---------- | ----- |
| Wake. Taste. Focus (main, exists) | Business | its own name, logo, current brown, receipt header/footer, registration text, website | our own look; no "Powered by" |
| Starter Demo Cafe (exists) | Starter | name, logo, address, phone, receipt text | Basics only; colour/icon/headline cards show "Not in your plan"; "Powered by" visible |
| **Kapeng Tagpuan** (new, owner `tagpuan.owner`) | Pro | teal `#0f766e`, Cafe style start, square icon, login headline "Kape para sa buong barangay", footer, address in Quezon City, phone `0917 555 0142`, website | colour + icon + headline; "Powered by" still visible; two orders with branded receipt data |
| **Hiraya Roasters** (new, owner `hiraya.owner`) | Business | deep indigo `#3730a3`, Default style, wide logo, 2 receipt lines, registration text | white label: no "Powered by"; side-by-side with the others to prove isolation |

Logos and icons are **monograms drawn with SkiaSharp inside the seed** (no binary files in the repo), pushed through
the same `BrandAssets` code the upload uses so derivatives exist. File names are deterministic in the seed (no new GUID
every deploy) so repeated deploys overwrite instead of piling files into storage. Login links for the new shops are
listed in the seed's final report like the customer order links. The seed also stamps a few "Brand updated" audit rows.

### 12. Tests

**.NET (`WTF.Tests`)**: `ColorRules` palette and contrast cases (shared with Angular); `BrandRules` gating by plan, incl.
downgrade hides values but keeps rows; `WebsiteUrlRules` (rejects `javascript:`, `data:`, `file:`, credentials, too long,
no host); `ExportNames` slugs (accents, emoji, empty, long, only symbols); public brand returns only 5.1 fields (reflection
test: DTO property allow-list); unknown/suspended/cancelled shops return the identical neutral body; two-tenant isolation
for resolver, images and cache keys; image rules (square-only icon, oversized, SVG, polyglot, zero byte, tiny, EXIF
rotation, animated WebP) and derivative sizes; upload failure leaves no orphan files; cleanup never deletes brand files;
route table and `PlanGatingTests` for every new route; `PlanFeatureCatalog` has text for the new keys; PDF bytes contain
the shop name and an image object, Excel opens and holds the name and a picture; file names equal on both sides;
security headers present (`nosniff` on image responses); rate limit policy exists; audit rows written without bytes.
**Angular (Vitest/Karma as in repo)**: `brand-colors` cases, `BrandService` (cache read/write, 800 ms timeout path,
offline, version change), `app-brand-logo` (logo, initials fallback, link/no link), `app-color-field`, receipt shop fields,
palette applied to CSS variables, the old `--shop-primary` is gone (grep test).
**Colour-specific:** contrast table for 40 colours (incl. yellow, red-like, near-white, near-black, grays) with expected auto text colour and suggestions; derivation never returns a pair below the limits; preview scoped to the panel leaves `<html>` variables unchanged until Save; "Try on the whole app" expires and never persists; reset restores the style accent exactly (pixel colour of a primary button before and after); status colours and kitchen board colours unchanged when the primary is red or green; Cafe and Default both follow the colour at 375/820/1440; swatch grid and picker usable by touch and keyboard.
**Playwright (>= 3 workers, own E2E tag/ports/stop file, throwaway DB, no flaky/skipped)**, each at **375 / 820 / 1440**
and **viewed by eye**: login (neutral, remembered shop, `?shop=` link, unknown slug = neutral), header/sidebar with long
name, tall logo, wide logo, no logo; colour change repaints buttons/focus/selected rows in both styles; gated cards on a
Starter shop; Business shop has no "Powered by" and a Pro shop has; receipt PNG shows logo + text; customer page, 404,
link-invalid, shop-unavailable; installed-manifest JSON per shop; XSS strings in every brand field render as text; two
shops side by side in two contexts; "Discard Changes?" on back from the Shop page; offline start-up uses the cached brand;
text grep: no literal "WTF" in `*.html` except the allow-list (product constant, platform area, "Powered by"). Existing
specs that assert "WTF" text or `alt="WTF Logo"` are updated in the same phase. Speed rules from `test-runtime.md` apply
(no fixed waits, shared logins, shards).

### 13. Phased rollout (each phase releasable alone; one squashed commit per phase; staging seed updated in each)

| Phase | Content | Effort | Needs |
| ----- | ------- | ------ | ----- |
| 0 | Decide questions (section 17) | 0.5 d | Pogi |
| 1 | **Security headers and image cache headers** (6 #8, 7): middleware, `nosniff`, immutable image caching, CSP report-only. Independent of branding, helps the whole app | 1 d | none |
| 2 | **Visible brand** (Starter+): `app-brand-logo` everywhere (header, sidebar, login after known shop, 404 pages, customer page), logo links (5.9), logo derivatives, `WebsiteUrl`, receipt shop fields and logo, product-name constant, `.app-logo` class replacing alt selectors, fix long-name overlap at 820, seed shops | 4 d | SQL `20270109` (columns) + dbsync |
| 3 | **Look** (`branding`): palette derivation (5.6) + shared cases, text-colour auto-pick, nearest-valid suggestion, remove dead `--shop-primary`, `app-color-field`, live preview, `ThemeBase`, plan gating of the cards, audit rows | 4 d | same script |
| 4 | **Public brand, login, PWA**: `/api/public/brand`, `BrandResolver` with `?shop=`, rate limit, `APP_INITIALIZER` + localStorage cache + pre-Angular script, remembered shop, shop link + QR, icon upload + derivatives, manifest route, favicon/theme-color swap, SW data group | 5 d | none beyond 2 |
| 5 | **Exports and notifications**: `ReportBrand` for PDF/Excel, `ExportNames`, file names both sides, push payload, SW and Android fallback title, gallery album, grep tests | 3 d | none |
| 6 | **White label and platform admin**: `whitelabel` flag behaviour, `app-powered-by`, platform Brand tab uses the shared cards, downgrade behaviour, shop brand reset action | 2 d | grant part of `20270109` |
| 7 | **Custom domains** (`TenantDomains`, verification, CORS from table, Android allowed hosts, subdomain login) | 4 d | SQL + DNS + hosting answers (Q9) |
| 8 | **Branded Android build** on request (brand folder, `@capacitor/assets`, Gradle flavor, own keystore/Firebase/Huawei entry, update source, runbook) | 1-2 wk first time | store accounts |

Phases 1-6 (WTF gone from every screen): about 19 working days; phases 1+2 alone (visible logo and receipts) about 5 days.
Deploy path: build on a branch off the Release B branch, laptop thread runs `20270109` on `.\SQLEXPRESS` then
`tools\dbsync.bat`, staging deploy from the branch, prod SQL runs from the Actions job. No feature flag needed: new
screens appear only when a shop sets values, and gated fields are inert until the grant runs. Rollback: remove the
values (brand returns to neutral); the columns are additive and harmless, nothing is dropped.

### 14. "Receipt logo" for thermal printing (recommendation, not blocking)

Today receipts are an **image** made in the browser (html-to-image) and printed/shared from there; thermal printing
([receipt-and-kitchen-printing](receipt-and-kitchen-printing.md)) is still planned and needs hardware.
**Recommendation:** (1) now, only the image receipt logo (`ReceiptLogoUrl`, falls back to Logo; the 384 px derivative);
(2) do **not** add a thermal column yet; (3) when the ESC/POS build starts, add the step "convert the receipt logo to a
1-bit image": generate on demand (and cache per `BrandVersion`) a monochrome, Floyd-Steinberg-dithered PNG at 384 px for
58 mm paper or 576 px for 80 mm, sent as a raster (`GS v 0`) by `PrinterService.printReceipt`; if it is missing or the printer
fails, print the shop name in double-height text. Reason: dithering needs a real printer to judge contrast, and paper
width is a per-device setting that does not exist yet, so building it blind risks rework. The shop owner's only decision
now is whether a simple one-colour logo should be encouraged (the Shop page hint says "a logo with strong contrast prints
best").

### 15. Risks and mitigations

- **Pre-login brand is imperfect** until domains: first login on a new device shows the product brand. Mitigation: shop
  link/QR and remembered shop.
- **Colour freedom** can still make poor combinations (e.g. brand colour used on tinted rows): derived tints are tested for
  contrast, ink is chosen by contrast, and clamping suggests a valid colour.
- **Cached PWA and iOS icons** update slowly: stated on the page; `BrandVersion` makes our side correct immediately.
- **Android push/update tied to the package**: branded builds need their own Firebase/Huawei entry and update source.
- **A missed hard-coded "WTF"** in a rare state (error toast, chat, export): grep tests plus a manual pass of every state in
  section 3 with a staging shop.
- **Security headers regress something** (inline script in `index.html`, Firebase SW, Azure blob images): CSP ships
  report-only first; the manual pass includes login, POS, customer link page, receipts, push.
- **Hosting limits** for the manifest route and wildcard domains on the current host (unknown): Q8, Q9.
- **Storage growth** from icon sets: replace-in-place per shop, deterministic seed names, cleanup knows brand URLs.
- **Trademark/terms** for removing our name belongs in subscription terms (lawyer), not decided here.

### 16. Where "WTF" is allowed to stay

Platform admin area; "Powered by WTF POS" (Starter/Pro); internal names (localStorage keys, containers, namespaces, DB, repo,
Firebase project, Java package); the first shop's own name; docs and CI. Everything else is brand-driven.

### 17. Decisions and open questions (each with my recommendation; decided by recommendation unless Pogi overturns)

| # | Question | Recommended choice |
| - | -------- | ------------------ |
| Q1 | Which release does white label ride in? The 12 Dec grouping puts it in D (platform: white label, onboarding, billing) while the coordinator brief says "Release B with onboarding and branch awareness" | Build it with pilot onboarding (they share the login link, domains and plan flags); not with branch awareness |
| Q2 | Runtime brand for everyone, branded APK later? | Runtime now; branded Android only on request as a paid add-on; never one build per shop |
| Q3 | Plan split | Basics on all plans; `branding` on Pro+Business; `whitelabel` on Business only (confirm against pricing) |
| Q4 | Show "Powered by WTF POS"? | Yes on login, customer page and a receipt line for Starter/Pro; hidden on Business |
| Q5 | Neutral name when no shop is known | "WTF POS" from one constant, easy to rename |
| Q6 | Colour model | Two editable colours (primary required, accent optional) on a fixed neutral base; Default/Cafe style stays and sets the start look; owner cannot change surfaces, text or status colours (5.6) |
| Q7 | Upload formats | PNG/JPEG/WebP only, no SVG; icon must be square and >= 512 px |
| Q8 | Dynamic manifest needs the API to answer `/manifest.webmanifest` on the app's host. Does the current host serve app and API from the same site? | Assume yes (staging/prod are one site on runasp.net); if not, phase 4 ships the favicon/title/colour swap and defers the installed name/icon |
| Q9 | Custom domains: which base domain, wildcard support, who buys DNS | Defer phase 7 until Pogi picks a domain; until then `?shop=` links |
| Q10 | Security headers as part of this work? | Yes, own phase 1, CSP report-only first |
| Q11 | Android package id | Keep `com.wtf.pos` for the shared app (decided 10 Nov); branded builds get their own |
| Q12 | Internal names | Leave all internal "wtf" names |
| Q13 | Receipt logo for thermal printers | Image receipt now; thermal bitmap when ESC/POS printing is built (section 14) |
| Q14 | Email | None today; rule written for the future |
| Q15 | Price of the branded Android add-on, and whether Business is the right plan for `whitelabel` | Pogi to set; not blocking phases 1-6 |
| Q16 | Platform area stays WTF-branded | Yes |
| Q17 | Allow the shop to hide its own address/phone on the customer page? | No for now (customers need contact info); revisit on request |
| Q18 | Should owners be able to pick any hex, or only from a curated set? | Both: 12 pre-validated swatches (incl. both style accents) plus a hex field and the OS picker, all passing the same rules |
| Q19 | Allow light primaries (yellow, orange) by switching button text to near-black? | Yes, automatic; it is safe and matches real brand colours |
| Q20 | New shop default: today `#6f4e37` brown matches no style | Default to the chosen style's own accent (green or terracotta); keep brown only for shops that already saved it |
| Q21 | Preview: scoped panel only, or also try on the whole app? | Both; "Try on the whole app" is in-memory for the tab only and never saved |
| Q22 | Reset: one button for colours only, or reset all brand? | Colours-only reset (kept separate from removing logo/text); platform admin can reset a whole shop brand to neutral |
| Q23 | Store derived values or only the two colours? | Only the two colours; derive on read so palette fixes reach every shop |
| Q24 | Show a "what will change" list under the colour preview? | Yes (Pogi approved 13 Dec), live and limited to what actually changes |
| Q25 | The old default brown `#6f4e37` | Counts as "no custom colour" (Pogi approved, per the UI/UX gap check on `release-b-uiux-gap-check`): the build script clears `PrimaryColor` to NULL on shops still holding exactly `#6f4e37`, so they follow their style accent; new shops start NULL. Only exact matches are cleared, idempotent, audited |

### 18. Where to start

Phase 1 (headers) can go in any time. Then phases 2 and 3 on a branch off the Release B branch (not off `main`), with the
laptop thread running `20270109` before the staging deploy. Update this file's status and `docs/ROADMAP.md` as each phase
lands.
