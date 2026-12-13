## Pilot and Shop Onboarding [Built on branch release-b-onboarding, 13 Dec 2026, not deployed; O5 later]

Goal: a new shop goes from "we agreed to try it" to "the owner took a first real order" with as little hand-holding as
possible, without weakening tenant separation, and without opening a door for abuse. Written from the code on
`release/release-a` (60 commits ahead of `main` at the time of writing). Part of Release B, next to
branch awareness (plan on branch `release-a-security-plan`, `docs/roadmap/branch-awareness.md`) and white labeling.

Related: [multiple-branches-and-tenants](multiple-branches-and-tenants.md) (tenants, platform admin, pricing),
[block-features-by-plan](block-features-by-plan.md) (plan features), [multiple-branches](multiple-branches.md) (Main branch),
[login-lockout](login-lockout.md) (throttle reused here), `docs/production-deployment-checklist.md`.

| Slice | Name                                                  | Status    |
| ----- | ----------------------------------------------------- | --------- |
| O1    | Owner invite link (replaces the handed-over password) | [Built]   |
| O2    | Starter menu choice and a proper template             | [Built]   |
| O3    | First-run wizard and setup checklist                  | [Built]   |
| O4    | Platform "Onboarding" view (stuck shops, resend)      | [Built]   |
| O5    | Access request form and approvals (optional, later)   | [Planned] |
| O6    | Pilot runbook, seed, tests (travels with each slice)  | [Built]   |

---

### 1. Where things stand today (checked in the code)

What already exists, so the plan builds on it and does not redo it:

- **Platform admin creates a shop** (`POST /api/platform/tenants`, `CreateTenantHandler`): validates name and slug
  (3 to 50 lowercase letters, numbers, dashes; reserved list: `www, api, app, admin, platform, shop, static, mail,
  support, login, wtf, test, demo, staging`), refuses a taken or tombstoned slug, takes a plan, then in **one
  transaction** (with an `sp_getapplock` so two creations cannot pick the same catalog ids): the tenant row (Trial or
  Active), the subscription (trial length from `Subscription:TrialDays`, 30; otherwise one paid month), brand defaults
  (`BrandDefaults.For(name)`), a **Main branch** (`IsMain`, code from the shop name, `Asia/Manila`), the **Owner** user
  (random 16-character password from an alphabet without look-alike characters, `MustChangePassword = true`, all-branches
  scope), the inactive "Customer Link" system user, and a **catalog copy** (`TenantCatalogTemplate.CopyAsync`: categories,
  sub-categories, add-on types, waste reasons, refund reasons). A platform audit row records it. The temporary password is
  returned **once** and shown in `platform-secret-dialog`.
- **Platform UI** (`features/platform`): tenants list, tenant detail (users, reset password, impersonate with reason and
  read-only default, suspend, resume, cancel, export, delete with typed slug and admin password), plans, billing, audit log.
- **Plans and trial**: `Plans` (features, `MaxUsers`, `MaxBranches`), `TenantSubscriptions` (period, grace days, discount),
  invoices, reminders. Gating is hybrid (feature keys in code, plan content as data).
- **Isolation**: `TenantId` on every tenant-owned entity, EF global filters, `SaveChanges` stamps the tenant, usernames
  globally unique (`UX_Users_Username`), per-tenant order numbers, legacy no-tenant tokens rejected, a request guard
  middleware that blocks suspended or cancelled shops, platform admin outside tenants (`PlatformAdmins`).
- **Login protection** (Release A1): `ILoginThrottle` (per-username lockout keyed by the typed name, real or not), a per
  address limit, and `LoginAttempts` cleanup. Platform login has its own limit (10 a minute per address).
- **Shop screens** an owner can use to set up: Shop (brand, plan), Branches, Users, Roles, Setup lists, Products and
  Catalog, Inventory.
- **Staging**: `src/WTF.StagingSeed` seeds a full demo shop and a small "starter" tenant
  (`00000000-0000-0000-0000-0000000000a2`).

What is missing (this plan):

1. **Credential handover is manual and weak.** A password is read out or pasted into a chat. There is no way for the
   owner to choose their own first password except after the first login.
2. **The catalog template is copied from the live pilot tenant** (`TenantDefaults.DefaultTenantId`). Anything the pilot
   edits or deletes silently changes what every future shop starts with, and the copy has categories but **no products**,
   so a new owner sees an empty menu with no guidance.
3. **No first-run experience.** After the forced password change the owner lands on an empty app. Nothing says "add your
   shop details, your menu, your staff, then try an order".
4. **No view of who is stuck.** Pogi cannot see which shops never added a product, or never took an order.
5. **No email or SMS sender** exists in the API (no SMTP or provider code), so nothing can be mailed to an owner.
6. **No sign-up path and no abuse limits** for creating shops (only the platform-admin login limit).
7. **No written pilot runbook** (what Pogi does, in what order, per new shop).

---

### 2. Decisions and recommendations (summary)

Each has a full question with its recommendation in section 13.

| Topic                   | Recommended                                                                                              |
| ----------------------- | -------------------------------------------------------------------------------------------------------- |
| How shops are created   | Platform admin creates them (as today). A public request form later (O5), approved by hand               |
| First owner login       | One-time **invite link** the owner opens to set their own password; temporary password stays as fallback |
| Email                   | Not now. Copy the link (or show a QR) and send it through Viber or Messenger. Mail behind an interface later |
| Starter data            | Owner chooses in the wizard: **blank** or **Coffee shop starter menu** (a real template, not a copy of the pilot) |
| Starter products        | Created **hidden from the POS** until the owner confirms prices (one "Publish menu" step)                |
| Demo data in real shops | None. Demo lives in staging and in a read-only demo shop later                                           |
| Plan at creation        | Platform admin picks the plan; trial uses the existing 30 days with the plan's features                  |
| Wizard                  | Skippable, Owner and Admin only, progress is computed from real data, never stored as ticks              |
| Abuse limits            | Rate limits on every public onboarding route, a daily cap on new shops, pending state, cleanup job       |

---

### 3. The target flow

```
Platform admin                 Owner (new shop)                           System
--------------                 ----------------                           ------
Create shop (name, slug,
  owner name + username,
  plan, trial yes/no)  ------> tenant + subscription + Main branch
                               + Owner (no usable password yet)
                               + invite (token hashed, 72 h)
Copy invite link / QR  ------> opens /welcome/<token>
(Viber, Messenger)             sees shop name, chooses own password,
                               accepts terms (version recorded)     --> token burned, session started
                               First-run wizard (3 short steps):
                                 1 Shop details (name, phone, address,
                                   logo and color if white labeling is in)
                                 2 Menu: blank / Coffee shop starter
                                 3 Staff: add first cashier (optional)
                               Dashboard with the setup checklist       --> progress computed from data
                               ... takes first order ...                --> checklist reaches 100%, card hides
Onboarding view shows progress,
stuck shops, resend invite
```

Rules of the flow:

- The invite replaces the password, it does not remove it: **"Reset password"** on the tenant detail page stays, and a
  platform admin can still create a temporary password if the owner cannot use a link (for example no phone data).
- Every step after the password is **skippable** and can be done later from the checklist. The wizard never blocks a
  shop from taking an order.
- Nothing in the flow is shown to roles that cannot act on it: wizard and checklist for Owner and Admin only.

---

### 4. New logic

**Invite (O1)**

- `OwnerInvites`: `Id`, `TenantId`, `UserId`, `TokenHash` (SHA-256 of a 32-byte random token, url-safe base64), `ExpiresAt`
  (default 72 hours, setting `Onboarding:InviteHours`), `UsedAt`, `RevokedAt`, `CreatedByPlatformAdmin`, `CreatedAt`.
  Only the hash is stored; the token is shown **once** to the platform admin (same secret dialog pattern), like the
  temporary password today.
- `GET /api/public/onboarding/invites/{token}` returns only what the page needs: shop name, the owner's first name and
  username, expiry. A wrong, expired, used or revoked token all return the **same** 404 body, so tokens cannot be probed
  for state.
- `POST /api/public/onboarding/invites/{token}/accept` with `{ password, acceptedTerms }`: sets the password (BCrypt, same
  hasher), clears `MustChangePassword`, burns the token **in the same transaction** (an `UPDATE ... WHERE UsedAt IS NULL`
  and a row count check, so two clicks cannot both win), writes `TermsAcceptedVersion` and time, signs the owner in
  (same token issue code as `LoginHandler`) and audits it (tenant audit and platform audit).
- A new invite revokes the earlier open one for that user ("Resend invite" = revoke and create).
- If the Owner already has a password and uses the normal login, any open invite is revoked on that first successful
  login, so a leaked old link is dead.
- Suspended or cancelled shops: the invite endpoints return 404 (the request guard already blocks the app; the public
  routes check status too).

**Starter template (O2)**

- A real template, not "whatever the pilot has now". Two choices considered; recommended is the first:
  1. **Template as data in code** (`TenantStarterMenu` in `WTF.Api/Common/Catalog`): categories, sub-categories,
     add-on types and options (Hot/Iced, sizes, milk, extra shot, syrups), and about 25 products with sample prices for a
     Philippine coffee shop. Reviewed in code review, versioned with releases, testable, no hidden dependency on a live
     tenant.
  2. A dedicated hidden "template" tenant row edited through the app. More flexible for Pogi, but needs an editing path
     and a guard so nothing ever reads it as a real shop. Not worth it for the first shop count.
- The **base setup** (categories, add-on types, waste reasons, refund reasons) is applied to every new shop, as today, but
  from the template and not from the pilot. Only the **starter products** are optional (the wizard choice).
- Starter products are created with `IsActive = false` (hidden from the POS and the customer link), with no marker in
  names or notes (the stable `TemplateKey` in section 8 identifies them). The wizard step 2 and the checklist item "Check your
  prices" end in a **Publish menu** action that activates them after the owner has seen the price list. Reason: a shop
  that sells at somebody else's sample prices by accident is the worst first-day bug.
- Prices, names and SKUs in the template are plain and believable; no "sample" in names.
- Inventory items are **not** seeded (an owner counts their own stock); recipes are not seeded.

**Progress (O3)**

- `OnboardingRules` in `src/WTF.Calculations` (pure, no EF): given a set of facts (`ShopDetailsFilled`, `HasLogoOrColor`,
  `ActiveProductCount`, `HasPublishedMenu`, `StaffCount`, `OrderCount`, `HasSecondBranch` optional) it returns each
  step's state and the percentage complete. Required steps count to 100%; optional steps (logo, extra branches,
  inventory, kitchen board) never hold it below 100%. Cases go into `shared/calculations/calculation-cases.json`, used by
  both `SharedCasesTests.cs` and the Angular specs.
- Steps (required unless marked optional):
  1. Shop details: brand name set (always true from creation) **plus** phone and address filled.
  2. Menu: at least 1 active product (a published menu).
  3. Staff: at least 1 user besides the Owner (optional for a one-person shop; it counts as done when skipped
     explicitly, see `DismissedSteps`).
  4. First order: at least 1 completed order.
  5. Optional: logo and color, receipt text, extra branches (only when the plan's `MaxBranches` > 1), inventory
     (only when the plan has the feature), kitchen board (when the plan has it).
- Progress is **derived from data** by one query (a handful of `EXISTS`/`COUNT` against tenant-filtered tables), never from
  ticks that can drift. Only "skip" and "dismiss" are stored.
- The first order "completed" uses the same "what counts as a sale" rule as the reports (`WTF.Calculations`), so a voided
  test order does not count.

**Abuse limits (O1 and O5)** are in section 7.

**Order of numbers and clocks.** A new shop's order numbers start at 1 (per-tenant counter already built). Time zone is
`Asia/Manila` and currency PHP for every new shop (locale settings arrive with white labeling; onboarding reads them from
there when they exist, and does not add its own).

---

### 5. Data and SQL

Dated, idempotent scripts in `tools/sql/` (next free dates at build time; **the numbers below are placeholders**, because
Release A holds `20270106` to `20270108` and white labeling and branch awareness are being planned in parallel). Each runs
on the real `WTF` database on `.\SQLEXPRESS` first, then `tools/dbsync.bat` (scaffold output kept exactly as generated;
only true duplicates removed if the build needs it, and said so). Production runs them in the "Deploy SQL Scripts
(Production)" job. Data scripts never overwrite data.

`2027xxxx_add_tenant_onboarding.sql`

- `TenantOnboarding` (`TenantId` PK and FK, `StartedAt`, `WizardCompletedAt`, `DismissedAt`, `StarterMenu` tinyint
  (0 none, 1 blank, 2 coffee shop), `DismissedSteps` nvarchar(200) comma list of step keys, `TermsAcceptedVersion`,
  `TermsAcceptedAt`). One row per tenant. Tenant-owned: has `TenantId`, so it gets the global filter and the leak test.
- `OwnerInvites` (as above). Index on `TokenHash` (unique), index on `(TenantId, UserId)`. **Not** tenant-filtered for
  the public lookup by token (platform-style `IgnoreQueryFilters`, in one handler only, with a review comment on why);
  every other read of it is tenant-scoped.
- `TenantSettings`: `ContactPhone`, `ContactAddress` if white labeling has not added them (check first; do not duplicate
  columns).
- **Backfill:** every existing tenant gets a `TenantOnboarding` row with `WizardCompletedAt = now` and
  `DismissedAt = now`, so the pilot shop and the staging shops never see a wizard they do not need. The script is safe to
  run twice (`NOT EXISTS`).
- Add to the tenant delete and export lists (`TenantTables.cs`) and to the keep list rules in the staging reset only if
  a table holds fixed setup (neither does; both are emptied by the reset).

`2027xxxx_add_signup_requests.sql` (only with O5): `SignupRequests` (platform-level, **no** `TenantId`): shop name,
requested slug, contact name, phone, optional email, plan interest, `Status` (new, approved, rejected, spam), `ReceivedAt`,
`IpHash`, `ApprovedTenantId`, `HandledBy`, `HandledAt`, `Note`. Raw IP is never stored, only a salted hash (enough to
count per address, not to identify a person). A cleanup job deletes handled requests after 90 days and spam after 7.

A dated script that adds the **Owner** permission `onboarding.view` is not needed: the wizard and checklist follow the
Owner and Admin roles; the platform onboarding view is `PlatformAdmin` only. If the roles matrix gains a
permission anyway, the role scripts follow the rule in `role-based-access.md`.

---

### 6. API surface (vertical slices, MediatR)

`Features/Onboarding/` with records above handlers, DTOs in `DTOs/`, endpoints in `Endpoints/OnboardingEndpoints.cs`
registered in `Program.cs`, and added to `RouteTableTests` and `PolicyMatrixTests`.

| Route                                                  | Who                | Purpose                                         |
| ------------------------------------------------------ | ------------------ | ----------------------------------------------- |
| `GET /api/public/onboarding/invites/{token}`           | anonymous, limited | Show the welcome page data                      |
| `POST /api/public/onboarding/invites/{token}/accept`   | anonymous, limited | Set password, accept terms, sign in             |
| `GET /api/onboarding`                                  | Owner, Admin       | Steps, states, percentage, wizard state         |
| `POST /api/onboarding/starter-menu`                    | Owner, Admin       | Apply blank or coffee shop starter (idempotent) |
| `POST /api/onboarding/publish-menu`                    | Owner, Admin       | Activate the starter products                   |
| `POST /api/onboarding/dismiss`, `/steps/{key}/skip`    | Owner, Admin       | Hide checklist, skip a step                     |
| `POST /api/platform/tenants/{id}/invites`              | PlatformAdmin      | Create or resend an invite (returns link once)  |
| `DELETE /api/platform/tenants/{id}/invites`            | PlatformAdmin      | Revoke open invites                             |
| `GET /api/platform/onboarding`                         | PlatformAdmin      | Progress per shop, stuck shops                  |
| `POST /api/public/signup-requests` (O5)                | anonymous, limited | Access request                                  |
| `GET/POST /api/platform/signup-requests...` (O5)       | PlatformAdmin      | List, approve (runs `CreateTenantCommand`), reject |

`CreateTenantCommand` gains `SendInvite` (default true). It stays the **only** place a tenant is created, so approvals
from O5 and the platform form share one code path (and one test set). The command does its work in the existing
transaction; the invite row is created in the same transaction.

The starter-menu and publish endpoints are **idempotent**: applying the same choice twice does not duplicate products
(match by a stable `TemplateKey` on the product, see section 8), and "blank" after "coffee shop" does not delete anything.

---

### 7. Security

- **Tenant isolation is the gate.** New tenant-owned tables get the filter and are added to the existing "every entity
  with `TenantId` has a filter" test. New DB tests: owner A cannot read or change onboarding of tenant B; an invite for
  tenant A cannot set the password of a user in tenant B (the accept handler looks the user up by `UserId` **and** the
  invite's `TenantId`); applying a starter menu in tenant B never touches tenant A's products; creating tenant B while A
  has data leaves A unchanged (row counts before and after). `IgnoreQueryFilters` stays confined to platform code and the
  one token lookup, with a test (or analyzer rule already in the repo) that lists where it is used.
- **Tokens.** 256 bits from `RandomNumberGenerator`; stored as SHA-256 hash; compared by looking up the hash (no
  early-exit string compare on the secret); single use enforced by the `UPDATE ... WHERE UsedAt IS NULL AND RevokedAt IS
  NULL AND ExpiresAt > now` row count; link goes in the **URL fragment or path** of a page that immediately posts it and
  then removes it from the address bar (`history.replaceState`), and the page sends `Referrer-Policy: no-referrer`, so the
  token does not leak through referrers or the access log of a third party. Never logged: not in Serilog/console output,
  not in audit details (audit stores "invite created for user X", never the token), not in error messages.
- **Brute force on the public routes.** A fixed-window limit per address (for example 20 a minute for GET and 5 for accept),
  plus the existing `ILoginThrottle` keyed by `invite:{hash prefix}` is not useful for guessing a 256-bit token; the
  real protection is entropy. The limits exist to stop scraping and noise. The accept route also counts failed password
  rule checks per token (5, then the invite is revoked and the platform admin is told) so a stolen link cannot be used to
  hammer anything.
- **Passwords.** The app today requires 8 characters (`ChangePasswordHandler.MinPasswordLength`). For the Owner
  chosen at accept time: **at least 12 characters, no composition rules**, refuse the username, the shop name and a short
  list of the most common passwords, and show a strength hint (length meter, not a score that rewards "P@ssw0rd1"). The
  rule lives in one place (`PasswordRules` in `WTF.Calculations.Security` next to `LoginLockoutRules`) and the Angular side
  mirrors it from shared cases. Raising it for everyone else is a separate decision (see questions).
- **Lockout** (Release A1) covers the new owner like any user the moment the account has a usable password. The invite
  accept path calls the same throttle for the username so it is no way around a lock.
- **Platform admin.** Creating shops and invites needs the PlatformAdmin policy; every action is in the **platform audit
  log** (shop created, invite created, resent, revoked, accepted, request approved or rejected). A daily cap on shops
  created by one admin (setting `Onboarding:MaxNewShopsPerDay`, default 10) stops a mistake or a stolen platform session
  from creating thousands of rows; the cap raises a clear message, it is not silent. Platform sessions already have their
  own login limit.
- **Slug and username races.** Slug has a unique index (verify; add one in the SQL script if only application code checks
  it today) and `UX_Users_Username` exists, so a race ends in a clean "already taken" error instead of a duplicate.
- **Enumeration.** The public routes never say whether a username or slug exists. The O5 form returns the same "Thanks, we
  will contact you" whether the slug is taken or not, and the admin sees the conflict. (Live slug availability while
  typing is useful for an owner but leaks existing shop names; recommended: **do not** offer it publicly; the platform
  admin form can check, since the admin is authenticated.)
- **Content.** Shop names, owner names, notes are text-encoded by Angular as always; the starter template is code, not user
  input. The request form accepts plain text only, with length limits, and strips control characters.
- **Privacy (Data Privacy Act, Philippines).** Collect the minimum on the form (shop, contact name, phone, optional email),
  show a privacy notice and consent checkbox, store the accepted version and time, delete rejected and spam requests
  quickly, never put contact details in logs. The legal text itself is Pogi's to supply (question 14).
- **Abuse of the request form (O5).** Per address limit (3 a hour, 10 a day), a honeypot field, a Cloudflare Turnstile
  or equivalent check (needs the verification host allowed in the API's outbound network), a global daily cap on stored
  requests (drop and count when exceeded), duplicate detection by phone and shop name, and **no tenant is ever created
  without a platform admin clicking approve**. That last rule is the strongest abuse control and is the reason O5 does not
  need phone OTP at first.
- **Trial abuse.** One trial per approved contact phone (checked at approval); trial shops get the plan's limits
  (`MaxUsers`, `MaxBranches`) and the existing storage rules; the trial end already moves a shop to the lapsed rule (reads
  work, writes get 402). Suspension and deletion procedures exist.
- **Impersonation** while helping a new shop stays read-only by default, with a reason, audited, and visible to the tenant
  (already built); the runbook says to use it only when the owner asks.

---

### 8. Coding approach

- Follow the repo rules: vertical slices, primary-constructor handlers, explicit access modifiers, braces everywhere, no
  summary comments, usings sorted A-Z, `dotnet-cs-cleanup` on each touched `.cs` file, `dotnet build` clean with **no new
  warnings**. Angular: standalone components, `inject()`, reactive forms, path aliases, explicit modifiers and return
  types, `ng build --configuration=development` clean.
- **Calculations in one place.** `OnboardingRules` and `PasswordRules` in `WTF.Calculations`, mirrored in
  `shared/calculations` on the Angular side, tests against the shared cases file on both sides. No percentage or "is this
  step done" logic inside a handler or component.
- **Stable template keys.** Template rows (categories, add-on types, products) carry a `TemplateKey` (a short constant
  such as `coffee.latte`), stored on the row, so applying the template twice matches instead of duplicating, and a future
  template version can add products without touching what the owner edited. Needs a nullable column on `Products`,
  `ProductCategories` and `AddOnTypes` in the SQL script (check whether `SystemKey` on `AddOnTypes` already serves; reuse,
  do not add a second key).
- **One creation path.** Platform form, request approval and the staging seed all go through `CreateTenantCommand` or the
  same shared service (`TenantProvisioner` extracted from the handler if the seed needs it), so there is no second way to
  build a shop that forgets the Main branch or the system user.
- **No new global state.** The wizard keeps its state on the server (`TenantOnboarding`), so it survives a refresh or a
  device change. The client holds only the current step in the router.
- **Offline.** The wizard and checklist need the network (they change setup data). The POS shell does not wait for them:
  `GET /api/onboarding` is fetched after first paint, errors are silent, and nothing about onboarding is in the offline
  queue. An offline shop never sees an onboarding error toast.
- **Feature switch.** `Onboarding:WizardEnabled` (default true in staging, true in prod after the pilot signs off) lets
  Pogi turn the wizard off for a shop he is setting up by hand, without a release.

---

### 9. UI and style

Follow the existing POS look; reuse shared components, do not invent new ones when one fits.

- **Components:** shared page header, `app-search-input` for lists, shared dialogs, alert, badge, avatar, the platform
  secret dialog for the invite link (copy button, QR, "shown once" text, 200 ms ease-out on open and close like the other
  dialogs). Buttons follow `docs/BUTTONS.md` (states and text), with disabled-while-saving and one clear primary action.
- **Welcome page (`/welcome/:token`)**: public route outside the shell, no sidebar, centered card on 820 and 1440, full
  width on 375 with the action bar at the bottom. Shows shop name, "Hi {first name}", username (read-only), password and
  confirm fields with show/hide, live rule checklist (12 characters, not the username), the terms checkbox with a link,
  and one primary **Set password and start**. An expired or used link shows one calm page with "Ask the shop that invited you
  for a new link"; no detail about why. It must work on a phone first (owners will open it from Viber).
- **First-run wizard (`/setup/welcome`)**: three steps with a progress header (step 1 of 3), **Back**, **Skip for now**
  and **Next**; on 375 a mobile bottom bar like the order editor, on 820 and 1440 a card with the same actions in the
  footer. Step transitions slide/fade at **200 ms ease-out**; reduced motion turns the movement off. Leaving a half-filled
  step asks the standard **"Discard Changes?"** dialog on back.
  - Step 1 Shop details: name, phone, address, optional logo and color (reuses the brand editor from white labeling
    rather than a copy; if white labeling is not merged yet the step shows name, phone and address only).
  - Step 2 Menu: two large choice cards (Blank, Coffee shop starter), the starter card shows a short preview list
    (counts of categories and products, a few names) and says plainly that prices are examples to be checked.
  - Step 3 Staff: name, username, role (Cashier default), generated first password shown once, or "Add later".
- **Setup checklist card** on the dashboard (and as the first card of the management hub until complete): percentage ring or
  bar, up to five rows each with an icon, one line, and a button that goes to the right screen (Shop, Products,
  Users, New order). Collapsible, dismissible ("Hide for now", comes back from the Shop page), disappears at 100% with a
  small "You are all set" state once. Never shown to Cashier/Kitchen/Viewer roles.
- **Publish menu**: the products list shows a banner while starter products are hidden ("12 products are hidden until you
  publish your menu") with **Review prices** and **Publish menu**; the publish confirmation lists the count.
- **Platform admin**: tenant detail gets an **Onboarding** section (progress, invite status: none, open until, accepted,
  revoked; buttons Create invite, Resend, Revoke). A new **Onboarding** list page (and, with O5, **Requests**) uses the
  list conventions: sortable column headers, the filters drawer for filters, paging like other platform lists, mobile
  bottom bar actions. Status chips reuse `platform-chip`.
- **Viewports and motion:** every new screen is checked and **looked at** (not only automated) at 375, 820 and 1440, in
  the default and the cafe look; screenshots saved to a project-folder subfolder (for example
  `onboarding/<screen>-375.png`). All transitions 200 ms ease-out. Accessibility: labels on every field, the rule
  checklist uses `aria-live="polite"`, focus moves to the first field of each step, visible focus rings, contrast checked.
- Strings: plain, friendly, short; PHP peso sign through the shared money pipe; dates through the shop time zone.

---

### 10. Performance

- **Tenant creation** is a one-off: a transaction of about 60 to 150 inserts (base setup plus optional 25 products and their
  add-on links). Insert in **one `SaveChanges` batch** per phase (as the template copy already does) and keep the
  `sp_getapplock` window short: do the id math and inserts inside the lock, send the audit row after commit. Expect well
  under a second; add a test that fails above a generous threshold on the throwaway database so a regression shows.
- **Progress query** runs once per dashboard load for Owner and Admin only: one SQL batch with `EXISTS` checks on
  indexed `TenantId` columns, cached per tenant for 60 seconds (same cache style as `TenantFeatureCache`), invalidated by
  the starter-menu and publish endpoints. A shop that finished or dismissed onboarding costs **no query at all** (the
  cached `TenantOnboarding` flag short-circuits it).
- **Frontend:** the welcome page, wizard and platform onboarding screens are **lazy-loaded** routes, so the POS bundle does
  not grow; the welcome page is not precached by the service worker (it is token-specific and online-only). The checklist
  card is a small standalone component loaded with `@defer` after the dashboard's first content.
- **No polling and no websockets** for onboarding; the platform onboarding list refreshes on demand and when the tab is
  focused again.
- **Public routes** are tiny (no EF graph loading, `AsNoTracking`, selecting only needed columns) and sit behind the rate
  limiter, so a scraper cannot make them expensive.
- **Cleanup job** (hosted service, runs daily at a quiet hour in `Asia/Manila`): deletes expired and used invites after 30
  days, handled requests after 90 days; one tenant's failure never stops the loop; batches of 500 rows.

---

### 11. Staging seed and demo data

Per the staging rule, every build slice updates `src/WTF.StagingSeed` in the same task so Pogi can demo onboarding the
moment it deploys. Seed is safe to run twice, uses `WTF.Calculations` for any totals, takes passwords only from
`STAGING_SEED_PASSWORD`, and uses believable data (no "test", "demo", "E2E", "seed", no lorem ipsum).

- The main demo shop (**Kape Kalye** style data already seeded) is marked onboarding **complete** (so the dashboard stays
  clean) and has the checklist hidden.
- The existing small starter tenant becomes a **"just opened" shop**: Main branch, owner, base setup, 30% progress (shop
  details filled, the starter menu applied but **not yet published**, no staff yet, no orders), so the wizard-complete
  checklist, the "hidden products" banner and the Publish menu action are all demonstrable.
- A third small shop **mid-way** (menu published, one cashier, 2 orders) so the platform Onboarding list shows three
  different states and a "stuck" shop (created 9 days ago, no order yet) using backdated `CreatedAt` values.
- One shop with an **open invite** and one with an **accepted** invite. Invite tokens are random each deploy and cannot be
  kept in the seed; the staging platform page shows "invite open, expires in 2 days" and the demo uses **Resend invite** to
  produce a fresh link on the spot. No token is written to the repo or to logs.
- With O5: two pending requests and one rejected (names and phone numbers in believable Philippine formats).
- The reset script needs no keep-list change (new tables are emptied automatically); `Plans` stays kept so plan choices
  exist on first run. Test reset and seed twice on a throwaway database before pushing.

---

### 12. Tests and rollout

**.NET (`WTF.Tests`, all calculations tests stay here)**

- `OnboardingRulesTests`, `PasswordRulesTests` (shared cases), invite lifecycle (create, accept, expire, reuse, revoke,
  resend revokes the old one, first normal login revokes it), concurrency (two accepts at once: exactly one wins),
  creation transaction (all rows present; a failure half-way leaves nothing), idempotent starter menu, publish menu,
  tenant isolation per new table, route table and policy matrix entries, rate limit policies present, cleanup job.
  Database tests run against the throwaway LocalDB database and are named so they join the existing parallel run.
- `dotnet test src/WTF.Tests` green, no skipped tests, no new warnings.

**Angular (Vitest/Karma as in the repo)**: wizard steps and Back/Skip/Next, discard dialog, welcome page rules and the
errors for a bad link, checklist states, platform onboarding list, specs reading the shared calculation cases.
`npx ng test --watch=false` and `npx ng build --configuration=development` green.

**Playwright** (skill `playwright-skill`, throwaway DB only, never the real `WTF` on `.\SQLEXPRESS`; cloud: project folder
`e2e-cloud/cloud-setup.sh`; the browser time zone `Asia/Manila`; accounts and password only for the throwaway database):

- **At least 3 workers**, its own E2E tag, ports and stop file for this thread, so it never collides with another thread.
- No `waitForTimeout` guesses: wait on responses and visible states; generated unique slugs and usernames per test; no
  retries hiding flakes; **no skipped or fixme tests**. Fix a flake at the cause or the slice is not done.
- Scenarios: platform admin creates a shop and an invite; owner opens the link in a fresh context, sees a bad-rule error,
  sets a good password, lands in the wizard; chooses the starter menu; products are hidden on the POS until Publish;
  publishes; adds a cashier; takes a first order; checklist reaches 100% and hides; expired, used and revoked links all
  show the same page; a Cashier never sees the wizard or the checklist; skipping and "Hide for now"; Back asks "Discard
  Changes?"; platform onboarding list sorts and filters (drawer); tenant A's owner cannot reach tenant B's onboarding
  routes (403/404); a suspended shop's invite fails.
- **Viewports 375 / 820 / 1440 are run for every new screen and the screenshots are looked at**, not only asserted.
- Runtime budget: new scenarios must fit the faster-test plan ([test-runtime](test-runtime.md)); API tests share setup
  and avoid fixed waits.

**Rollout**

1. Slices land on branches off `release/release-a`, one concern per commit, linear history, **no PRs**; never `main`
   without Pogi saying "push it". Pogi's rule on fewer, tidier commits applies (a squash pass at the end, tree identical).
2. SQL runs on the real `WTF` DB first, then `tools/dbsync.bat`; a laptop thread does it before staging deploys of the
   branch (as in Release A). Production gets the scripts through the "Deploy SQL Scripts (Production)" job on a tag.
3. Staging deploy from the release branch, run the Playwright suite, Pogi demos the three seeded shop states.
4. **Pilot with the first real outside shop** using the runbook below; fix what it shows before O5.
5. Rollback: tables are additive and the wizard has a switch; turning `Onboarding:WizardEnabled` off returns the old
   behavior (owner just logs in after "Reset password"). Invites can be revoked from the platform page.

**Pilot runbook** (to be written into `docs/pilot-onboarding-runbook.md` with O1, not now): confirm the plan and trial
terms, create the shop, send the invite link by Viber, wait for the owner to set the password, watch the platform
onboarding view, a 15-minute call for the menu and staff, first order together, day-3 and day-7 check-ins, and what to
record (what confused them) back into this file.

---

### 13. Open questions (each with a recommendation)

Per Pogi's recommendation rule, a build thread decides with the recommendation and its final report lists each question and
the choice taken.

1. **How are shops created?** (a) Platform admin only, (b) plus a public request form approved by hand, (c) full
   self-serve sign-up. **Recommend (a) now, (b) as O5 after the pilot.** Self-serve needs billing, abuse handling and
   support capacity that do not exist yet.
2. **First owner login: invite link or temporary password?** **Recommend the invite link** (owner chooses the password,
   nothing secret is typed in a chat), with the temporary password kept as a fallback.
3. **Send email?** There is no sender in the code. **Recommend no email in O1**: copy link and QR, send via Viber or
   Messenger (what shops here actually use). Put an `IEmailSender` interface in only when a provider is chosen (needs
   a provider account, domain verification (SPF/DKIM), and an allowed outbound host).
4. **Starter products: create them, and active or hidden?** **Recommend a choice in the wizard (Blank or Coffee shop
   starter), products created hidden until the owner presses Publish menu.** Alternative: active at once (faster, riskier
   on prices).
5. **Where does the template come from?** **Recommend template in code** (`TenantStarterMenu`), not a copy of the pilot
   tenant and not a hidden template tenant. Pogi reviews the list of products and sample prices before it ships.
6. **Demo orders or sample data in a real shop?** **Recommend none.** A trial with fake orders pollutes real reports and
   gives a false first impression. Offer a read-only **demo shop** (login on the sign-in page, reserved slug already
   exists) later if sales want it.
7. **Plan and trial at creation.** **Recommend the platform admin picks the plan and trial yes/no (as today), with the
   existing 30-day trial** and the plan's real limits during the trial. Whether the trial should include Pro features is a
   pricing decision for Pogi (`graceful-plan-gating.md` shows what happens at the end).
8. **Owner password rule.** Today 8 characters for everyone. **Recommend 12 minimum for the Owner at invite accept, no
   composition rules, common-password and shop-name check,** and raising everyone else later in its own change. Alternative:
   raise to 10 for all now.
9. **Phone/SMS verification (OTP) for sign-up requests.** **Recommend not now**: costs money per message and approval by
   hand already prevents fake shops. Revisit if O5 goes self-serve.
10. **CAPTCHA on the request form.** **Recommend Cloudflare Turnstile** plus a honeypot and rate limits; the verification
    host must be allowed outbound. If not allowed in time, ship with honeypot and limits only (approval is manual anyway).
11. **Shop address and login.** Login is by globally unique username; the slug is not typed anywhere by staff. With
    wildcard subdomains undecided, **recommend the invite page and the Shop screen show the shop name and address**, and
    onboarding does not depend on subdomains (so it keeps working on `wtfbyfaith` hosting). Revisit with the subdomain
    decision.
12. **Is the wizard mandatory or skippable, and who sees it?** **Recommend skippable at every step, Owner and Admin only,
    and a "Hide for now" on the checklist.** A blocking wizard annoys a busy owner on a Saturday morning.
13. **How are "done" states stored?** **Recommend computed from real data**, storing only skip and dismiss. Alternative
    (stored ticks) drifts when someone deletes the product later.
14. **Terms and privacy notice.** Needs legal text and a version string from Pogi (and the accountant or a lawyer).
    **Recommend recording the accepted version and time at invite accept** and linking the text from the welcome page;
    ship a short plain-language placeholder only if Pogi approves it.
15. **Release grouping.** The coordinator briefed this as part of Release B (with white labeling and branch awareness);
    Pogi's later A-E grouping note files "pilot onboarding" and white labeling under D (platform/white label). **Recommend
    keeping onboarding in the same release as white labeling** (the wizard step 1 reuses the brand editor), whichever
    letter it ends up under; please confirm the letter.
16. **Daily cap on new shops.** **Recommend 10 a day per platform admin, configurable**, with a clear error message.
17. **Logo and color in the wizard** depend on white labeling being merged first. **Recommend shipping the wizard with
    name, phone and address, and adding the logo/color step when white labeling lands** (the step list is data-driven).
18. **Shop with branches.** Main exists from creation. **Recommend the wizard never mentions branches** unless the plan's
    `MaxBranches` is above 1, then only as an optional checklist row (matches the "a shop that never adds a branch never sees
    one" rule in the branch plan).
19. **Pilot runbook and success measure.** **Recommend writing the runbook with O1 and measuring "time from invite to first
    order" per shop** (the platform Onboarding list shows it), with a target such as under one day for the pilot.
20. **Keeping the invite token out of the access log.** The accept page is a normal GET with the token in the path.
    **Recommend path-token plus `Referrer-Policy: no-referrer` and no query-string logging of that route**, noting that the
    MonsterASP host logs may still hold the path; the 72-hour expiry and single use limit that exposure. Alternative: a
    URL fragment (`#token`), which servers never see, at the cost of a slightly more complex page. **Prefer the fragment if
    the host keeps request logs.**

---

### 14. Order of work and sizes

Rough sizes assume the Release A branch as the base. Slices commit separately and stay small; run the cleanup skill,
build, tests and Playwright for each.

| Order | Slice                                   | Size   | Depends on                          |
| ----- | --------------------------------------- | ------ | ----------------------------------- |
| 1     | O1 invite link, welcome page, runbook   | medium | SQL script, dbsync                  |
| 2     | O2 starter template and template keys   | medium | SQL script (`TemplateKey`), O1 not needed |
| 3     | O3 wizard and checklist, `OnboardingRules` | large | O1, O2; white labeling for logo step (optional) |
| 4     | O4 platform onboarding view             | small  | O1, O3                              |
| 5     | Pilot with a real outside shop          | -      | O1 to O4, runbook                   |
| 6     | O5 request form, approvals, limits      | medium | Pilot result; Turnstile decision    |

O1 and O2 can be built in parallel in two threads (different files, different SQL scripts, replayed linearly afterwards).
Everything stays docs-only until Pogi gives the go; this file and the row in `docs/ROADMAP.md` are updated whenever status
or design changes.

## Build notes (13 Dec 2026)

Branch `release-b-onboarding` (off `release/release-a`). SQL `20270113_add_tenant_onboarding.sql` and
`20270114_add_product_template_key.sql` must run on the real DB (`.\SQLEXPRESS`) before `tools\dbsync.bat`; the entity
files in the branch are hand-written in scaffold style until that rescaffold. `20270115` (O5 signup requests) is not built.

What changed against the plan, and why:

- The wizard lives at `/getting-started` (steps `shop`, `menu`, `staff`), as the gap check asked. The colour step waits for
  the white-label branch; the shop step offers the logo only.
- No duplicate contact columns: phone and address reuse `TenantSettings.Phone/Address`.
- `CreateTenantCommand.SendInvite` defaults to false at the API so existing callers keep a temporary password; the
  platform form turns it on. Only shops created with an invite get a `TenantOnboarding` row. A shop with no row counts as
  complete (every shop that existed before this release).
- Wizard, checklist and starter menu use the existing `BrandManage` policy (Owner and Admin). No new permission.
- No terms checkbox or terms columns: there is no legal text yet. No daily new-shop cap (Q16). No email sending: the link
  is copied or scanned from a QR code (small `qrcode-generator` library, drawn client side).
- Starter products are created inactive with a `TemplateKey` (matched by key, so applying twice adds nothing) and go live
  with Publish menu. Categories are matched by name (no key column).
- Invite token: 32 random bytes, only the SHA-256 is stored, single use through one conditional update, all dead links give
  the same 404 page. A normal password sign-in revokes open invites. Accept is rate limited (5 per minute) next to the
  existing login lockout.
- Progress is derived from real data; only skips and dismissal are stored.
- Invite links open in the browser, not the Android app.

Tests: `OnboardingDatabaseTests` (10), shared cases `onboardingProgress`, `passwordRules`, `onboardingStuck`,
Angular specs for each new piece, and `src/wtf-e2e/tests/onboarding/onboarding.spec.ts` (15, with 375/820/1440 layout checks).
The staging seed adds four shops at different stages (just invited, starter menu unpublished, three quarters done, stuck).
