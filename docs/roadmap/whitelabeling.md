## White-labeling and Branding (logo, text, colors, app icon) [Planned, plan written 6 Dec 2026]

Goal: a shop sees its own name, logo, colors and wording everywhere a person (staff or customer) can see, and "WTF"
shows up only where we choose (a small "Powered by" line, platform admin, our own shop). This file replaces the thin
"Phase 2 - Branding settings" in [multiple-branches-and-tenants](multiple-branches-and-tenants.md), which stays as
history. Written against the release branch (`release/offline7-kitchen-branches`, head 0b01c60).

### 1. What already exists (so we do not rebuild it)

Built in multi-tenant phase 4: `TenantSettings` (one row per shop) with ShopName, ShortName, Tagline, LogoUrl, Address,
Phone, Email, ReceiptHeader, ReceiptFooter, RegistrationText, PrimaryColor (+ SeniorPwd, Vat, Kitchen flags). Endpoints
`GET/PUT /api/settings/brand`, `POST/DELETE /api/settings/brand/logo`, `GET /api/public/order-links/{token}/brand`.
Shop page (Management > Shop > Brand), platform admin Brand tab, `BrandService` (name in the header, sidebar, customer
page and the browser title) and `ColorRules` (contrast check). **Gaps found in the audit:**

- The uploaded logo is stored but shown **nowhere**: login, header, sidebar, 404, customer page, receipt and PDF all use
  the fixed `logo_new.png` / the text "WTF".
- ReceiptHeader, ReceiptFooter and RegistrationText are saved but no receipt renders them.
- `PrimaryColor` only sets the CSS variable `--shop-primary`; no style reads it, so the colour changes nothing visible.
- Before login nobody knows the shop, so the login page cannot show a shop brand at all (usernames are global).
- The manifest, favicons, PWA icons, push notification text and the Android app are fixed at build time.

### 2. Inventory: every WTF-specific location

Legend for the "Level" column: **T** = per tenant at runtime (a setting), **B** = per build (white-label APK/PWA
build only), **P** = product/platform (stays WTF, or one neutral product name), **I** = internal, invisible, leave.

#### 2.1 Web app (src/wtf-pos)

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
| `core/theme/themes.ts`, `src/theme-cafe.css`, `theme-styles.css` | style ids `light` (green #047857) and `cafe` (terracotta #b4532a); CSS selectors `img[alt='WTF Logo']` | T | Tenant colour feeds the style (see 4.4); replace the alt-based CSS selectors with a class |
| localStorage / key names `wtf-theme`, `wtf-plan-snapshot`, `wtf-subscription-*`, `wtf-device-*`, `wtf-offline-counter`, `wtf.kitchen.*`, `wtf.public-cart.*`, `wtf-refresh` | internal | I | Leave (renaming logs people out and loses offline queue) |
| `environments/*.ts` | `githubRepoOwner/Name` (FreyjaFia/WTF, used by the in-app update check), Firebase `wtf-pos` project, `wtfbyfaith(-staging).runasp.net` | P / B | Leave for the shared app; per-build for a branded app (see 5) |
| `package.json` name `wtf-pos`, `angular.json` project `wtf-pos` | internal | I | Leave |
| Platform area (`platform-shell.html` "WTF") | our admin tool | P | Stays WTF (or the neutral product name) |

#### 2.2 API (src/WTF.Api, WTF.Domain)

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
| `/api/settings/brand/logo` | stores under `images/brand` | T | Move to `images/{tenantId}/brand` and add to the stale-image cleanup scope (known gap) |

#### 2.3 Android (src/wtf-pos/android, capacitor.config.ts)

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

#### 2.4 Deploy, staging, tests, docs, repo

| Where | What | Level | Fix |
| ----- | ---- | ----- | --- |
| `.github/workflows/main.yml` | job names, artifact names, APK name | I | Leave; add a manual "Branded APK" workflow later |
| `src/WTF.StagingSeed` | demo shops: the main shop and "Starter Demo Cafe" (slug `starter-demo`) | T | Seed brand data on the demo shops (see 7) |
| `src/wtf-e2e`, `WTF.E2E.Database`, `WTF.Tests` | tests named `wtf`, `WTF_Test_*` DBs, asserts on text "WTF" in places | I | Update only the assertions that check visible brand text |
| `docs/*`, `CLAUDE.md`, `.github/copilot-instructions.md`, `README.md`, `app_offline.htm` | project name "WTF (Wake. Taste. Focus)" | P | Leave; `app_offline.htm` (maintenance page) gets the neutral product name |
| Repo `FreyjaFia/WTF`, domains `wtfbyfaith.runasp.net` | hosting | P | Leave; custom domains are a separate phase |

### 3. Per-tenant (runtime) versus per-build, and how it ties to plans

**Rule:** anything a shop can change without us shipping a build is a **tenant setting**. Only things the phone's
operating system or an app store fixes at install time (launcher name, launcher icon, splash, package id, push project,
update source) are **per build**.

| Layer | What | How | Plans |
| ----- | ---- | --- | ----- |
| Basics (already built) | name, short name, tagline, logo, address, phone, email, receipt text, colour | Shop page | **All plans** (it is the shop's own data, and customers see it) |
| Look and feel | logo shown in app, receipt and PDF logo, app icon (favicon/PWA/home-screen), colour driving the app style, login page branding, wording footer | Shop page + dynamic brand endpoint | **Pro** and up: plain colour/logo on Starter too (keep it cheap, it sells the product); the rest on Pro |
| Full white label (new plan feature `whitelabel`) | hides every "Powered by WTF POS" line, custom domain, branded PWA name/icon on the home screen | Plan feature flag, checked server side and in the UI like the others | **Business** (plan with the most features; confirm against pricing) |
| Branded Android app | own name, icon, splash, package id, own Play Store listing | Build pipeline, per store, human steps | **Paid add-on** (setup fee + yearly), not a toggle |
| Installable PWA (web) | already has the shop name/icon if the manifest is dynamic | Dynamic manifest | Included with Look and feel |

Plan gating mechanics (same pattern as the other flags): add `PlanFeatures.Whitelabel` to the catalog
(`PlanFeatureCatalog`, label "White label", description "Remove WTF mentions and use your own web address.", group
"Control"); hide the controls and show "Not in your plan" when off (hybrid gating decision); on downgrade the extras are
kept in the database but not shown (the "Powered by" line returns). The brand endpoint returns `showPoweredBy`, so the
rule lives in one place (API) and `WTF.Calculations` holds any rule that decides it (`BrandRules.ShowPoweredBy(plan)`),
with cases in `calculation-cases.json`.

### 4. Design

#### 4.1 One brand object

`GET /api/public/brand` (anonymous, cached 5 minutes, ETag) resolves the shop from, in order: the host (custom domain or
`{slug}.base-domain`), a `?shop={slug}` query, otherwise the **product brand** (neutral). It returns only public data:
name, short name, tagline, logo, icon, colours, style, footer text, showPoweredBy, contact. Signed-in users keep using
`/api/settings/brand` (adds the private fields). `BrandService` loads it before first paint (APP_INITIALIZER, with a
cached copy in localStorage so offline start-up and the lock screen show the right brand).

#### 4.2 Product brand versus shop brand

Add `Product:Name` (default `WTF POS`) and `Product:Tagline` to appsettings and a `PRODUCT_NAME` constant for the
Angular default. Everything that today says "WTF" as a fallback uses it. Our own pilot shop is just a tenant named WTF.
This keeps "WTF" out of buyer-visible places without erasing our identity from the platform area.

#### 4.3 Login page (the hard one)

Today usernames are global, so the page cannot know the shop. Layered answer, cheapest first:
1. **Remembered shop on the device**: `wtf-device-tenant` already exists; after one login the page shows that shop's
   logo and name next time (also on Android and installed PWA). No new UI.
2. **Shop link**: each shop gets a login link `https://{host}/login?shop={slug}` (shown on the Shop page with a copy
   button and QR); also what staff bookmark or install as PWA.
3. **Subdomain / custom domain** (phase 5): `cafe.example.com` resolves the shop from the host.
4. Otherwise the neutral product brand with "Powered by" (nothing leaks another shop's name).
Never show a list of shops or reveal whether a username exists.

#### 4.4 Colours and style

Keep the style switcher (Default, Cafe) for layout/fonts. The tenant's primary colour overrides the style's accent
(`--color-primary`, brand, focus rings and primary buttons) through derived CSS variables: compute hover/dark/light
tints and the readable text colour in one place (`shared/calculations/brand-colors.ts`, with a matching `ColorRules`
case in `calculation-cases.json`). Optional second `AccentColor`. Default style per shop (`ThemeBase`: light or cafe)
so a new shop opens in its look. The existing contrast check stays and also checks the colour against white buttons,
and against the dark text colour.

#### 4.5 Receipts, exports, notifications

- Receipt image/print: logo, ReceiptHeader, address/phone, RegistrationText, ReceiptFooter, shop name; mono logo option
  later for thermal printing (ties to [receipt-and-kitchen-printing](receipt-and-kitchen-printing.md)).
- PDF and Excel: company name and logo from the shop; file names `{slug}-…`; one `ExportNames` helper used by the API,
  mirrored in Angular, with a shared case.
- Push and bell: payload carries `shopName` and `icon`; the client fallback title is the shop name; the service worker
  and Android push use `icon` when present.
- Email (future): any template reads the brand through one `IBrandProvider`.

#### 4.6 PWA manifest and icons

`/manifest.webmanifest` becomes an API route (`manifest+json`, per shop) so the **installed** web app has the shop name,
icon and theme colour. The shop uploads **one** square 512 px icon (PNG, safe area explained on the page); the API
generates 192, 512, maskable and apple-touch sizes and the favicon (server-side resize, cached in blob storage under
`images/{tenantId}/brand/`). Fallback: the default WTF icons. Limit: an already-installed PWA only refreshes its
name/icon when the browser re-reads the manifest (usually days), and iOS caches the home-screen icon at install time.

#### 4.7 Logo links home (and optional shop website)

- **In the app** (header on mobile, sidebar on desktop): the shop logo + name is a link (`routerLink`) to the signed-in
  user's home page, the same place the first menu item goes (the role's landing page: Orders/POS for staff, Kitchen for
  the Kitchen role). Real `<a>` with `aria-label="{shop name} home"`, keyboard focus ring, no full reload; hidden or
  inert on the lock screen. Also on the 404 and "not available" pages (link goes to home, or to login when signed out).
  Unsaved-changes guard still asks "Discard Changes?" when leaving an edit page by the logo.
- **Login page**: the logo links to the shop's optional website (`WebsiteUrl`) when set, opening in a new tab with
  `rel="noopener noreferrer"`; when not set it is not a link (the login page is already "home"; no loop to itself).
- **Customer page / receipt**: the customer-facing logo links to the shop website only when `WebsiteUrl` is set; nothing
  otherwise. Printed/PNG receipts show the address as plain text (no link).
- **Shop website setting**: new optional field on the Brand/Shop page, validated as `https://` or `http://` only (no
  `javascript:` or other schemes), max 300 characters, normalised on save; shown in the public brand object so the login
  and customer pages can use it. Available on all plans (basic field, no gating).
- Offline: the in-app home link works offline (route only); the website link just does nothing without a connection.

### 5. Options and recommendation

| Option | What | Pros | Cons |
| ------ | ---- | ---- | ---- |
| A. Runtime brand only | everything in section 4; one shared app and one APK | cheap, one release for everyone, instant changes, matches multi-tenant design | the Android launcher name/icon stays "WTF POS"; the in-store listing is ours |
| B. A plus branded builds on request | A, then a pipeline that turns a brand folder into a signed APK/AAB per store | real white label; stores own their listing | support per store: store accounts, review, updates, push per package, update source |
| C. One build per tenant for everyone | every shop gets its own build | strongest brand | does not scale; contradicts one DB, one deploy |

**Recommendation: A first, then B only when a paying shop asks, priced as an add-on. Not C.** A already removes WTF from
every screen, receipt, export, notification and installed-web icon; the only visible leftover is the Android launcher
label and icon, which an installed PWA (dynamic manifest) covers for shops that do not need the Play Store.

### 6. Data model and SQL (plan only; run on the real WTF DB `.\SQLEXPRESS` first, then `tools\dbsync.bat`)

Script `tools/sql/2026XXXX_add_whitelabel_brand.sql` (date it when built; idempotent with `IF COL_LENGTH`/`IF NOT EXISTS`,
never overwrites data, nothing dropped). Keep dbsync output as generated; the cloud scaffold is not the source of truth.

`TenantSettings` adds:
- `IconUrl nvarchar(500) NULL` (square app icon / favicon source)
- `ReceiptLogoUrl nvarchar(500) NULL` (optional; falls back to LogoUrl)
- `AccentColor nvarchar(7) NULL`
- `ThemeBase nvarchar(20) NOT NULL DEFAULT 'light'` (`light` or `cafe`)
- `LoginHeadline nvarchar(150) NULL`, `FooterText nvarchar(200) NULL` (replaces the hard-coded copyright line)
- `WebsiteUrl nvarchar(300) NULL` (optional shop website; target of the logo link on login and customer pages)
- `ShowPoweredBy` is **not stored**: computed from the plan feature.

New table `TenantDomains` (phase 5): `Id uniqueidentifier`, `TenantId`, `Host nvarchar(200)` unique, `IsPrimary bit`,
`VerifiedAt datetime2 NULL`, `CreatedAt`. Tenant-owned (EF filter) except the host lookup, which uses `IgnoreQueryFilters`
in one place (`BrandResolver`), like other pre-login lookups.

`Plans.Features` text gets the new key `whitelabel` for the top plan (data script, idempotent). Plan flags in the
platform editor pick it up from `PlanFeatureCatalog` automatically.

Staging reset (`tools/staging/reset_staging_data.sql`): new column/table are emptied with the shop data; `Plans` is on
the keep list already.

### 7. Phased rollout

Each phase is releasable alone. Every phase updates the staging seed (see CLAUDE.md) so Pogi can demo it.

| Phase | Content | Effort | Needs |
| ----- | ------- | ------ | ----- |
| 0 | Decide the open questions (section 9), product name, plan for `whitelabel` | 0.5 day | Pogi |
| 1 | **Make the existing brand visible.** Logo in header/sidebar/login-after-known-shop/404/customer page; logo links to home (4.7); receipt header/footer/registration; `--shop-primary` actually drives the primary colour (4.4); page title; default name constant; footer text; alt/CSS selector cleanup; move logo to `images/{tenantId}/brand` and add to stale-image cleanup | 3 days | no SQL except `FooterText`, `ThemeBase`, `AccentColor` |
| 2 | **Public brand + login + PWA.** `GET /api/public/brand`, `BrandResolver` (host / `?shop=`), start-up load with cache, remembered shop on login, shop login link + QR, dynamic manifest, icon upload with generated sizes, favicon swap | 5 days | SQL (`IconUrl`, `LoginHeadline`) |
| 3 | **Exports and notifications.** PDF logo and company name, Excel names, file names, push payload `shopName`/`icon`, service worker and gallery album name, grep tests | 3 days | none |
| 4 | **Plan gating and platform admin.** `whitelabel` feature, "Powered by" line (login, customer page, receipt footer option), brand tab shows all new fields (incl. website link), downgrade behaviour, not-in-plan states | 2 days | data script on `Plans` |
| 5 | **Custom domains.** `TenantDomains`, platform admin adds/verifies a host, CORS allow-list from the table, Android allowed hosts, subdomain login (needs the domain question answered) | 4 days | SQL + DNS + hosting wildcard support |
| 6 | **Branded Android build (on request).** Brand folder (`brand.json` + icon/splash sources), `@capacitor/assets`, Gradle flavor dimension, per-brand Firebase/Huawei entries, manual workflow producing a signed AAB with the store's own keystore, update source per brand, runbook | 1-2 weeks the first time, then ~1 day per store | store accounts, keystore, Huawei app |

Total for phases 1-4 (the part that removes WTF from every screen): about 13 working days.

### 8. Tests

- Brand fallback (no shop → product brand), host and `?shop=` resolution, no private fields on the public endpoint,
  a shop never sees another shop's brand, plan flag hides "Powered by" and extras (and restores them on downgrade).
- Colours: derived tints and text colour are readable for a set of colours (shared cases, both sides); a poor pair is
  refused.
- Templates grep (as planned in the older doc): no literal "WTF" in `*.html` except the product-brand constant, platform
  area and the "Powered by" line; same for notification and export strings in the API.
- Playwright, 3 viewports (375/820/1440), viewed visually: login with remembered shop, header/sidebar logo, receipt,
  customer page, 404, installed-manifest JSON, two shops side by side with different colours, a Starter shop (no
  extras) and a Business shop (no "Powered by"). Throwaway DB only.
- Export files: PDF/Excel carry the shop name and logo (open and read the bytes), file names match client and server.

### 9. Risks

- **Pre-login brand** cannot be perfect until subdomains/custom domains; the first login on a device shows the product
  brand. Mitigation: shop link and QR, remembered shop.
- **Colour freedom vs readability**: any tenant colour must work for buttons, text and focus rings in both styles; ship
  derived tints with a contrast test, and clamp rather than refuse where possible.
- **Cached PWA/iOS icons** update slowly; tell the shop on the page.
- **Android push and updates are tied to the package**: a branded app needs its own push entry and update source or it
  silently loses notifications/updates.
- **Customer-facing leaks**: a missed hard-coded "WTF" in a rarely seen state (error page, chat message, export). The
  grep test and a manual pass of every state in section 2 are the safety net.
- **Logo files**: user uploads (size, type, SVG scripts). Reuse the existing image checks; no SVG in v1.
- **Cross-tenant cache** on the public endpoint: cache key must include the resolved shop (host/slug), never be shared.
- **Our identity**: removing "WTF" from the product for shops that pay for it; trademark/terms wording belongs in the
  subscription terms (accountant/lawyer, not decided here).

### 10. Decisions taken in this plan (Pogi can overturn any)

Each was decided by recommendation, as agreed, and is listed so nothing is hidden.

| # | Question | Choice (recommended) |
| - | -------- | -------------------- |
| 1 | Runtime brand for everyone, or a branded build per shop? | Runtime for everyone; branded APK later, paid add-on (option A then B) |
| 2 | Which plans get what? | Basics on all plans; look-and-feel on Pro and up; `whitelabel` (no "Powered by", custom domain) on the top plan |
| 3 | Show "Powered by WTF POS"? | Yes by default on login, customer page and receipt option; removable with `whitelabel` |
| 4 | What does the app say when no shop is known? | A neutral product brand "WTF POS" (the constant can be changed in one place) |
| 5 | How does the login know the shop? | Remembered shop on the device, then shop link/QR, then subdomain/custom domain |
| 6 | Where does the shop colour apply? | Replaces the accent in both styles; the Default/Cafe switch stays; optional default style per shop |
| 7 | PWA name and icon | Dynamic manifest and one uploaded 512 px icon with generated sizes |
| 8 | Android package id | Keep `com.wtf.pos` for the shared app (decided 10 Nov); branded builds get their own id |
| 9 | Internal names (localStorage keys, containers, namespaces, repo, DB name, Firebase project) | Leave as WTF; not user-visible, renaming has migration risk |
| 10 | Logo format | PNG/JPEG/WebP only, no SVG in v1 |
| 11 | Platform admin area | Stays WTF-branded |
| 12 | Email | None today; rule written for the future |
| 13 | Where does the logo click go? | In the app: home page of the signed-in user. Login and customer pages: the shop's optional website, only if set (new `WebsiteUrl` field), else not a link |

**Still needs Pogi's answer before phase 5/6** (not blocking phases 1-4): which domain subdomains live under (and whether
the host allows wildcards); price of the branded app add-on; whether Business really is the top plan name for
`whitelabel`; the product name if "WTF POS" should change.

### 11. Where to start

Phase 1, because it fixes visible gaps with no schema risk (logo shown, receipt text printed, colour applied). Build on
the release branch, run the new SQL on `.\SQLEXPRESS` first, then `tools\dbsync.bat`, and update the staging seed with
two demo shops that look clearly different (name, logo, colour, receipt text) plus one on the top plan with no "Powered
by" line.
