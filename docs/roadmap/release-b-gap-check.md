## Release B gap check: onboarding, white labeling, branch awareness [Review, 13 Dec 2026, docs only]

Reviewed the three plans against the code on `release/release-a` (plans: `onboarding-plan` d2ab04d, `whitelabel-plan-v2` 7a8bb94,
`branch-awareness-plan-v2` 92ea5c1). Nothing was built. Each finding gives a severity, where it is, and a recommendation.
Severity: **High** = would break the build, the data, or the demo if not settled before building. **Medium** = rework or a
missed requirement. **Low** = polish.

Note on naming: the plans all say "Release B", but the A to E grouping Pogi pasted on 12 Dec has B as daily operations and
puts whitelabel, onboarding and open-in-app in D. Branch awareness is not in that list. Decide the labels before the
branch and roadmap names are fixed (branch awareness Question 11 already asks).

### 1. High

**H1. SQL script numbers collide (three plans, one number).** Branch awareness takes `20270109` and `20270110`,
white labeling takes `20270109` (plus a later domains script), onboarding uses `2027xxxx` placeholders (two or three
scripts). `tools/sql` today ends at `20270108`.
Recommendation: reserve now, in this order of landing: branch awareness `20270109` (IsStocked), `20270110`
(notification branch); white labeling `20270111` (brand columns and plan grant), domains `20270112` later; onboarding
`20270113` (tables and backfill), `20270114` (TemplateKey), `20270115` (signup requests, only with O5). Put the table in
`docs/ROADMAP.md`. Numbers only fix the order scripts run in production; each is idempotent and independent, so a later
renumber of an unbuilt script is cheap, but a built and run script is never renamed.

**H2. The e2e and test database is built from the EF model, not from the SQL scripts.** `WTF.E2E.Database/Program.cs`
uses `EnsureCreated` and re-creates seed rows by hand (it already mirrors the refund-reason defaults of `20270107`).
Everything the three scripts do beyond adding a column is therefore invisible to tests unless mirrored:
the `IsStocked` default of 1 (EF model needs `HasDefaultValue(true)`; otherwise a hand-written `new ItemBranchStock` in a
test gets `false` and every item looks not stocked), the `branding` and `whitelabel` plan grants, the onboarding
backfill (existing shops get "wizard complete", otherwise every e2e shop opens the wizard and every spec breaks), the
`BrandVersion` and `ThemeBase` defaults, and the notification branch backfill.
Recommendation: add a short "test database parity" item to each plan's first slice, and make onboarding's default for a
tenant with no `TenantOnboarding` row mean "complete", so a missing row can never trap an old shop in the wizard.
`SqlScriptTests` should assert it for each script (run twice, same result).

**H3. Open redirect in the push click handler is real today, and two plans edit the same file.** `firebase-messaging-sw.js`
does `new URL(path, origin)` on `data.path`, so `//evil.example` leaves the app. Branch awareness fixes it (section 6),
white labeling also edits the service worker (brand data group, fallback title) and the push payload (brand title and
`BrandVersion`), and branch awareness adds `branchId` to the payload and a `?wtfBranch` parameter.
Recommendation: one owner for the worker file. Land the path hardening and payload contract first (a small "push payload v2"
commit: `type, kind, path, subjectId, branchId, brandVersion?`), then both plans build on it. Treat the existing
`//` case as a security fix that does not wait for the branch work.

**H4. Staging seed conflicts: three plans rewrite the same two shops and one 2,000-line file.**
- `Starter Demo Cafe` (tenant `...a2`): white labeling keeps it as the Starter-plan brand example with logo and receipt
  text; onboarding turns it into the "just opened, 30% done, menu unpublished, no staff, no orders" shop. The seed
  already gives it 2 extra staff, customers and 45 orders (`SeedStarterBulkAsync`), so the onboarding state contradicts
  existing data and the white-labeling "two orders" shop.
- The name itself says "Demo", which the seed rule forbids ("no test, demo, E2E ..." in names). It is also the tenant
  slug `starter-demo`. Renaming changes login links.
- Branch awareness assumes new inventory items ("Cold Brew Keg", "Nitro Cartridges", "Ube Syrup") that are not in the
  seed's item list (Oat Milk exists; the other three do not).
- All three edit `src/WTF.StagingSeed/Program.cs` (single file, over 2,300 lines), so parallel branches will conflict on
  every replay.
Recommendation: give each plan its own new shops and leave the existing Starter shop alone: white labeling keeps
Kapeng Tagpuan and Hiraya Roasters (check these are believable and not "demo"), onboarding adds **new** shops for
"just opened", "mid-way", "stuck", plus invite states, and does not reuse `...a2`. Rename Starter Demo Cafe to a real-looking
name once, in a separate small commit before the three plans build, accepting the slug change. Split the seed file by
feature (partial classes or `Seeds/*.cs`) as the very first commit so the plans do not collide. Add the three missing
inventory items in the branch-awareness seed step.

**H5. Public, unauthenticated surface grows in two plans without a shared design.** Onboarding adds
`/api/public/onboarding/invites/{token}` (and accept), white labeling adds `/api/public/brand` with `?shop=` and a host
resolver, and onboarding O5 adds a public sign-up request. Today there are only four rate-limit policies and the only
anonymous tenant lookup is the order-link token.
Risks: shop enumeration through `?shop=` (slug guessing reveals a customer list and plan via brand fields), cache keys
that mix shops, and a public endpoint reachable before login that loads settings with filters off.
Recommendation: one public-lookup rule for both: a single `PublicTenantLookup` with `IgnoreQueryFilters` in one method,
returns only name, logo, colours and nothing about plan or status, the same response for unknown and suspended shops,
own rate limit policy per route kind (invite accept stricter than brand read), no per-address counters stored raw (use
the salted hash already planned for O5). Build it once in white labeling phase 4 or before, and have onboarding's welcome page
call it for the shop look.

### 2. Medium

**M1. Duplicate columns on `TenantSettings`.** Onboarding lists `ContactPhone` and `ContactAddress` "if white labeling has not
added them", but `Phone` and `Address` already exist (and `Email`). Remove that line; reuse the existing columns.
White labeling adds `WebsiteUrl`, onboarding's wizard step "shop details" should offer address, phone, email and website
from the same card, so the wizard step is a view over the Shop page, not a second form.

**M2. Plan gating overlaps.** White labeling adds `branding` and `whitelabel`; the onboarding checklist and wizard have
logo and colour steps; a trial shop's plan decides whether colour is available. Onboarding does not say what a Starter
shop sees. Recommendation: wizard and checklist build their step list from the shop's plan features
(`branding` step hidden, not "locked"), through the same `PlanFeatures` check, and a test asserts a Starter shop has no step it cannot finish.
Branch awareness gates on the existing `branches` feature, which is right. Also: new plan keys must be added to
`PlanFeatureDriftTests` (it compares the catalog with the SQL), to `PlanFeatureCatalog.Texts`, and to the platform plan editor.

**M3. White labeling's grant script vs a later plan edit.** The `PlatformAuditLog` guard pattern is right, but the grant
must also apply to plans created before it ran and to plans created in the staging reset (`Plans` is on the keep list).
Verify the reset keeps `PlatformAuditLog`, otherwise the guard row is wiped on each staging deploy and the grant
re-applies over a plan edit made by Pogi on staging.

**M4. Branch awareness bell and push work vs white labeling title and onboarding links.** Notification kinds and
`NotificationBranchResolver` are touched by branch awareness only, but onboarding adds platform-side nudges
("shop stuck") with no branch and white labeling replaces the "WTF" push title with the shop name. Make the push
title come from one function that takes the shop brand and the kind, so branch chips and brand names do not each patch
the sender.

**M5. Header and layout collisions at 375, 820 and 1440.** White labeling puts the logo in header and sidebar; branch
awareness adds branch chips to bell rows and a banner on item details; the header already has the branch switcher and
a known 820 overlap between a long shop name and the Order Details title (noted in Release A, still "seen, not fixed";
white labeling lists it as phase 2). Do the 820 fix and the logo placement in one pass, before the chips, and view all
three widths with a long shop name, a wide logo, and three branches in the same screenshot set. Onboarding's checklist card on the
dashboard needs the same long-name test.

**M6. Shared files that more than one plan edits** (conflict list, so order and owners are chosen up front):
`TenantSetting` entity and `WTFDbContext.Tenancy.cs` (WL, onboarding), `BrandHandlers.cs` and `PublicBrandDto` (WL, onboarding welcome page),
`CreateTenantHandler` / `CreateTenantCommand` (onboarding invite, WL default brand, BA none), `TenantCatalogTemplate`
(onboarding starter menu; also copies from `TenantDefaults.DefaultTenantId`, so the pilot shop edits change new shops, which
onboarding identifies as gap 2 but the white-label default look is also read from it), `PushNotificationService` and the
service worker (H3), `notification` DTOs and Alerts page (BA only), `platform-tenant-detail` (WL Brand tab, onboarding
invite and progress, platform onboarding page), `Program.cs` endpoint registration and rate limits, `RouteTableTests`,
`PolicyMatrixTests`, `docs/ROADMAP.md`, the StagingSeed (H4).
Recommendation: order of landing below (section 4), one slice per thread, replay linearly after each.

**M7. Starter menu (onboarding) meets stocked-at (branch awareness).** A starter menu that includes recipes or inventory
items must create `ItemBranchStocks` rows through `StockBranchRows` (the single place that adds them, and the one BA changes),
with `IsStocked = true`, and new branches added later must follow the same rule. Add a test: apply the coffee-shop starter,
add a branch, add an item, every item has a stocked row at every branch. Also onboarding's `TemplateKey` approach
needs the same idempotency check against items and add-ons, not only products.

**M8. Offline, PWA and Android.** White labeling changes the manifest, icons and start-up brand cache (APP_INITIALIZER, a
pre-Angular script, service-worker data group); branch awareness changes the service worker click handler and a
`?wtfBranch` start-up switch; onboarding's invite page opens in a browser, possibly inside the Android app. Points to check:
the manifest is static (`public/manifest.webmanifest`, `"WTF POS"`), so a dynamic manifest route needs the service worker
not to cache the static one first; the branch switch at start-up must not run while the first-run brand fetch is still
pending (two reloads); the Android wrapper (`com.wtf.pos`) opens a fixed origin, so invite links and shop links only work
in the browser until open-in-app (App Links) is built. State that in the onboarding runbook rather than leaving it implied.
Stock screens are not cached offline (BA says so); the onboarding checklist and brand fetch must degrade to the cached
brand, never block start-up.

**M9. Tenant scoping of new tables.** `TenantTables.For` reads the model, so `TenantOnboarding` and (future)
`TenantDomains` are picked up by export and delete only if they implement `ITenantOwned`. `OwnerInvites` is looked up by token
without a tenant, so decide if it is tenant-owned (then public lookup needs `IgnoreQueryFilters`, as the plan says)
and make sure the delete and export lists include it and never export `TokenHash` (add to `SecretColumns`, which has only
`PasswordHash` and `Token`). Also `SignupRequests` has no tenant: add it to the "global table" test allow-list, as was
done for `LoginAttempts`.

**M10. Performance cross-effects.** BA rewrites `EvaluateAsync` and the item list query; onboarding adds a progress
check on every dashboard load (counts of products, staff, orders); white labeling adds a brand fetch on every start.
Recommendation: the onboarding checklist computes from a cached per-shop snapshot (invalidate on the existing
save paths, or compute only while the checklist is not dismissed and cache 60 seconds), never on every request, and the brand fetch carries the
`BrandVersion` so a changed brand is one extra request, not a reload.

### 3. Low

- **L1.** BA seed says two orders have no branch set; confirm against the seed (the seed already stamps orders with
  `BranchCode`). Re-check before relying on it.
- **L2.** BA assumes `RecordNavigationService` is reached from "Alerts rows and push taps"; it exists, and `push-notification.service.ts` already reads
  `branchId`. Fine, but there is no `?wtfBranch` anywhere yet, so the start-up switch is new code, not a tweak.
- **L3.** Onboarding says the temporary password is shown once; the invite plan replaces it. Remove the "read the
  password out" runbook text and keep a break-glass reset (platform reset exists).
- **L4.** WL plan says receipt logo for thermal printers is a recommendation, not a blocker; BA and onboarding do not need it.
  Keep it out of the first release.
- **L5.** Terms version acceptance (onboarding) has no text; Pogi must supply the terms and privacy copy, or the step stays off.
- **L6.** All three plans repeat a copy of the coding rules; keep the rules in `.github/copilot-instructions.md` only
  and link, so they do not drift.
- **L7.** E2E timing: three plans add specs at three viewports on top of about 1,700 existing tests (about 21 minutes
  with 4 workers). Budget a shared fixture (`openWorld`) per plan and avoid fixed waits; run the full suite once per
  release branch, not per slice.
- **L8.** Customer-facing pages (order link page, 404, "shop unavailable") appear in both WL (logo, no "Powered by")
  and onboarding (invite expired page). Use the same shell component for all of them.

### 4. Suggested order and dependencies

1. **Prep (small, first):** reserve SQL numbers (H1), split the seed file and rename the Starter shop (H4), push payload v2 and
   path hardening (H3), test-database parity helper (H2).
2. **Branch awareness slices 1 to 3** (shared picker, IsStocked, item UI) and **white labeling phase 1** (security headers) in parallel.
   They share no files except the seed (now split).
3. **Branch awareness slice 4** (notification branch, push) together with **white labeling phase 2** (visible brand):
   do the 820 header fix first, then both land.
4. **Public lookup (H5)**, then white labeling phase 4 (public brand, PWA) and onboarding O1 (invite and welcome page).
5. **Onboarding O2 and O3** (starter menu, wizard), after BA slice 2 (M7) and WL phase 3 (so the wizard's colour step is real).
6. White labeling phases 5 and 6, branch awareness slices 5 to 7, onboarding O4.
7. Later: WL custom domains (needs DNS answers), branded Android build, onboarding O5 after the pilot.

Whole Release B in one deploy is risky (three SQL sets plus dbsync). Recommendation: two staging deploys, first branch
awareness plus WL phases 1 and 2, then the rest.

### 5. Questions this review adds (each with a recommendation)

| # | Question | Recommendation |
| - | -------- | -------------- |
| 1 | Rename Starter Demo Cafe (slug `starter-demo`) to a real-looking name? | Yes, once, before building |
| 2 | Release labels (B or D, per the A to E grouping)? | Keep names by feature; fix labels when Pogi decides |
| 3 | One public shop lookup for brand and invites? | Yes, built once, same answer for unknown and suspended shops |
| 4 | Missing onboarding row means complete? | Yes |
| 5 | Two staging deploys instead of one? | Yes |
