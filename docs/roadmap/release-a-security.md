## Release A: Login Protection, Void Approval, Refunds With Reasons [Planned, 8 Dec 2026, decisions open]

Release A groups three small features that all protect the till and the shop's data. They are planned together so they share
one set of ideas (who may do a risky thing, how a manager signs off, what we write in the audit trail), but each can be built
and shipped on its own slice.

| Slice | What it does | Depends on |
| ----- | ------------ | ---------- |
| A1 Login rate limit and lockout | Stops password guessing on the shop login, tells the owner, lets an admin unlock | nothing |
| A2 Manager approval for voids | A cashier needs a manager's OK to cancel or refund (on the spot with the manager's password, or by a request the manager approves on their own device) | A1 (the approval password check uses A1's lockout), A3 (the reason) |
| A3 Refunds with reasons | A shop-managed list of refund reasons, a proper refund record (who, why, how much, who approved), a Refunds report | nothing |

Build order: **A1, A3, A2.** A1 and A3 do not touch each other. A2 comes last because it needs both.

**Out of Release A (Pogi, 8 Dec 2026): fingerprint / passkey login.** Its plan stays on branch `claude/project-thread-r865ju`.
Nothing here depends on it; the login rate limit (A1) is useful on its own and the passkey plan already says to add it first,
so A1 simply satisfies that.

### Update 9 Dec 2026 (main is now v1.24.0)

Main moved after the first version of this plan. What changed in the code, and what it changes here:

- **One wording for alerts.** `WTF.Calculations/Orders/OrderAlertRules` now holds the title and body of every order alert, used by the device push, the bell row and the staging seed alike. Every new alert in Release A gets the same treatment: a small rules class in `WTF.Calculations` (`SecurityAlertRules` for A1, `VoidAlertRules` for A2) used by the push, the bell row and the seed, with a test file next to `OrderAlertRulesTests`.
- **One way to open a bell row.** `RecordNavigationService.open(path, branchId)` is now the only way the bell, the Notifications page and a push tap open a page, and `BranchService.switchForRecord` switches the branch first when the row names one the person may use (skipped on All branches, offline, or a branch they cannot use; a loop guard stops repeated reloads). New rows in A1 and A2 must not navigate on their own.
- **Bell rows carry the branch, for orders.** The branch of a row is worked out when the list is read (`BranchesOfOrdersAsync`, from the order the row's `SubjectId` points to, only for branches the person may use), and pushes carry `branchId` in their data. Rows about anything that is not an order have no branch yet; that gap is the Branch awareness plan ([branch-awareness](branch-awareness.md)).
- **Order lookups cross branches.** `GetOrderByIdHandler` finds an order in any branch the person may use (filter off, allowed branches checked). The new void request lookups below copy that pattern.
- **Wording and routes of order alerts changed:** "Order completed" when an order is created already paid, and orders other than accepted-unpaid ones open on details, not the editor. Void and refund alerts (`SendOrderStatusChangedAsync`) are unchanged and still fire when the void runs.
- **Seed and tests.** The staging seed writes bell rows through the shared wording and spreads order rows over branches so the bell switch can be shown; e2e tests for the bell live in `tests/notifications/bell-links.spec.ts` and `same-page-navigation.spec.ts`; the .NET tests got `SqlServerAvailability` and faster database setup. New seed rows and tests below follow those.

### What exists today (read from the code on 8 Dec 2026)

- **Login.** `POST /api/auth/login` (`LoginHandler`) is anonymous and has **no rate limit and no lockout**. Usernames are
  globally unique, so the login has no shop field. A wrong user or password returns a bare 401. The password check is
  BCrypt. Only the Platform Admin login has protection: `PlatformLoginHandler` locks after 5 failures for 15 minutes
  (`PlatformAdmins.FailedAttempts / LockedUntil`) and the route has a 10 per minute per address limit
  (`PlatformEndpoints.LoginRateLimitPolicy`). `Program.cs` already has the `AddRateLimiter` setup and a
  `RateLimiting:Multiplier` setting the browser tests use. `POST /api/auth/change-password` checks the current password with
  no limit either.
- **Void and refund are one endpoint.** `PATCH /api/orders/{id}/void` (`VoidOrderHandler`) behind `orders.write`. A
  Pending order becomes Cancelled; a Completed order becomes Refunded (whole order only). A refund requires a free-text note
  (max 500, saved in `Orders.Note`), and the refund dialog asks which lines were **not** returned to stock (those become waste
  through `IOrderStockService.RestoreForOrderAsync`). It writes an `OrderVoided` audit entry, posts a system chat line,
  notifies (SignalR dashboard, push `SendOrderStatusChangedAsync`, kitchen "stop making" push), and claims the status row so two
  people cannot void twice. Orders waiting for approval or review cannot be voided (they are accepted or rejected instead).
  Every role that can take orders (Cashier included) can refund today.
- **UI.** The order editor shows Cancel Order (pending); order details shows Refund Order when `canRefund()` (completed and
  `authService.canWriteOrders()`), with the modal in `order-details.ts` (`openRefundModal`, `confirmRefund`, not-returned
  lines). Voided orders are listed by the **Voided Orders report** (`GetVoidedOrdersReportHandler`, reason read from
  `Orders.Note` through `VoidedOrderKinds.ReasonFor`) and by the audit log.
- **Reuse candidates.** Permissions are catalog keys (`PermissionCatalog`, `PermissionKeys`, `SystemRolePermissions`,
  `AppPolicies`); plan features via `PlanFeatures`. Notifications go through `INotificationAudience` (permission + branch
  aware, always-on groups like `HeldOrders`) and the bell. The "Needs attention" page (`features/orders/needs-attention`,
  `NeedsAttentionService`) already lists awaiting-approval orders, held offline sales and unsynced orders with counts. The
  waste-reason list (`features/management/waste-reasons`, `wastereasons.read` / `.manage`) is the model for a shop-managed
  reason list. The audit log (`IAuditService`, `AuditAction` / `AuditEntityType` enums, filter drawer, Excel/PDF export) needs
  a real `UserId` (`AuditLog.UserId` is not nullable).
- **Reports.** `SalesRules` counts a Refunded order as a void (never revenue) and subtracts its total as "refunded"; Cancelled
  never counts. Nothing about refunds changes there for full refunds, so no change to `calculation-cases.json` is needed unless
  Question 5 (tips) is answered "refund tips".

---

## A1. Login rate limit and lockout

### Goal and rules

Make password guessing slow and visible without letting an attacker lock a real cashier out for long.

1. **Per username:** 5 wrong passwords within 15 minutes lock that username for **15 minutes**. A correct password after the
   lock ends (or an admin unlock) resets it. The 15 minutes is the same as the Platform Admin lock, so the two behave alike.
2. **Per address:** at most **20 login attempts per minute per IP** (ASP.NET rate limiter, like the platform policy but looser
   because one shop shares one router). Over the limit: 429 with `Retry-After`.
3. **The lock is the same for names that do not exist.** If "unknown name" answered differently from "locked", the lock would
   tell an attacker which usernames exist. So the counters are keyed by the *typed* username (trimmed, lower-case), whether or
   not it exists. The answer to a wrong password is the same 401 as today; only after the 5th failure does the answer change to
   the lock message, for real and invented names alike.
4. **The correct password during a lock is still refused**, with the lock message (so a guesser cannot find the password by
   trying during the lock). The message tells the person how long to wait and to ask the shop owner to unlock.
5. **Same rule everywhere a password is checked:** change password (`/api/auth/change-password`, keyed by the signed-in
   username) and the manager approval password in A2 use the same counter, so they cannot be used to guess around the login.
   Refresh tokens are long random strings; no change.
6. **Offline is untouched.** A signed-in POS keeps working offline on its stored session; lockout only decides new sign-ins,
   which need the server anyway. Locking a user does not sign out sessions already open (see Question 1 for revoking them).

The decision itself is a pure rule, `WTF.Calculations/Security/LoginLockoutRules` (inputs: failure times for the username, the
last reset time, now; output: allowed, or locked until). Settings (5, 15 minutes, 20 per minute) are constants in that class;
tests in `WTF.Tests/Calculations`. No Angular copy: the server is the authority and the POS only shows what the server says.

### Data (script `tools/sql/20270106_add_login_attempts.sql`)

One table outside the shop filter (a login happens before we know the shop, like `dbo.PlatformAdmins`):

`dbo.LoginAttempts`: `Id bigint identity`, `UsernameKey nvarchar(50)` (normalized typed name, truncated), `IpAddress
nvarchar(45) null`, `AttemptedAt datetime2`, `Succeeded bit`, `UserId uniqueidentifier null` (set when the name exists),
`TenantId uniqueidentifier null`, `ClearedAt datetime2 null` (set on an unlock: failures before it do not count).
Indexes: `(UsernameKey, AttemptedAt)` and `(IpAddress, AttemptedAt)`. No tenant query filter; reads go only through the login
and unlock code. Rows older than 30 days are deleted by a small hosted cleanup (same pattern as the stale image cleanup and
the monthly report scheduler); nothing else reads old rows. Why a table and not columns on `Users`: it also covers names that
do not exist (rule 3), survives an app restart (an in-memory counter would forget on every IIS recycle) and keeps the history
for the audit view. Script is idempotent (`IF OBJECT_ID(...) IS NULL`), run on `.\SQLEXPRESS` first, then `tools\dbsync.bat`
(scaffold output kept as generated). No change to the reset script's keep list (the table is not shop data; the reset script
should empty it so staging starts clean, so add it to the empty list, not the keep list; check how the script lists tables).

### API

- `LoginHandler`: normalize the typed username, ask `ILoginThrottle.CheckAsync(usernameKey)`, then verify as today, then
  record the attempt. To keep timing similar for unknown names, run a BCrypt verify against a fixed dummy hash when the user
  is not found (today an unknown name returns instantly, which leaks existence by timing). The handler returns a result type
  (success, invalid, locked with `LockedUntil`) instead of `null`.
- `AuthEndpoints /login`: success 200; invalid 401 `{ "code": "invalid_credentials" }`; locked 429 `{ "code": "locked",
  "retryAfterSeconds": n }` and a `Retry-After` header. A per-IP policy `auth-login-policy` is added with
  `RequireRateLimiting` (multiplied by `RateLimiting:Multiplier` like the others). `RouteTableTests` snapshot is updated (the
  route stays anonymous; the snapshot records the new limiter if it lists them).
- **Client address behind the host.** `Program.cs` has no forwarded-headers setup. Behind the shared host (runasp.net) the
  address the API sees may be the proxy's, which would make the per-IP limit hit every shop at once. Before building, check what
  `HttpContext.Connection.RemoteIpAddress` shows on staging; if it is the proxy, add `UseForwardedHeaders` limited to the known
  proxy. The per-username lock does not depend on this, which is why it is the main protection and the IP limit only a net.
- New endpoint `POST /api/users/{id}/unlock` behind `users.write`: sets `ClearedAt` on the user's recent failures, audit
  `UserUnlocked`. The Platform Admin password reset (`ResetTenantUserPasswordHandler`) also clears the lock.
- Audit (`AuditAction` additions, appended at the end of the enum; `AuditLog.Action` is a string column so order is harmless):
  `UserLoginFailed` (existing user only, new values: IP and reason), `UserLocked`, `UserUnlocked`. Attempts on names that do
  not exist are in `LoginAttempts` only (the audit table needs a real user). Passwords are never logged.
- **Notification.** When a username becomes locked (existing user only), people with `users.write` in that shop get a bell row
  and a push: "Maria Santos was locked out after 5 wrong passwords" (kind `UserLocked`, new always-on group `security`, like
  `HeldOrders`: it cannot be muted). Sent once per lock, not per failure. Wording lives in `WTF.Calculations/Security/SecurityAlertRules`
  (push, bell row and seed share it, as `OrderAlertRules` does for orders). The row's `SubjectId` is the user and its path is the
  user editor; users are shop-wide, so the row names no branch and the bell simply opens the page through
  `RecordNavigationService` (no custom navigation).

### UI

- **Login page** (`features/login`): on 429 show the lock message under the form (the existing alert style), disable the Sign In
  button and show a live countdown ("Try again in 12:41") that re-enables itself. Wrong password keeps today's message. The
  remaining-attempts count is **not** shown (it would help a guesser). Works at 375/820/1440 like the rest of the page.
- **Users list and editor** (Management > Users): a "Locked" badge in the row (and in the card on 375), a **Locked** option in
  the filters drawer's status filter, and an **Unlock** button in the user editor (secondary style, confirm dialog "Unlock
  Maria?"). Hidden without `users.write`. The sortable-column rules stay as they are.
- **Audit Logs:** the three new actions appear in the existing actions filter (it reads the enum) and in the exports.
- No new page. The platform area's tenant user list shows the lock and its reset clears it (small addition).

### Multi-tenant, branch, plan, offline

Tenant: login runs before the shop is known, so the table is global (documented exception, like PlatformAdmins); the unlock
endpoint and the notification are shop-scoped through the user's `TenantId`. Branch: not applicable. Plan: **all plans**
(security is not an upsell; no `PlanFeatures` change). Offline: described in rule 6.

### Tests

- .NET: `LoginLockoutRulesTests` (5 fails lock, window expiry, reset on success, unlock marker, boundary of 4th/5th/6th);
  `LoginHandlerTests` (invalid vs locked, correct password during lock refused, unknown name locks the same way, dummy hash
  path, audit rows, notification once); `UserDatabaseTests` for unlock (tenant check, needs `users.write`); `RouteTableTests`.
- Angular: login spec for the 429 countdown and re-enable; users list spec for the Locked badge, filter and Unlock action.
- Playwright (separate port and tag, throwaway DB): sign in wrong 5 times, see the lock and countdown at 375/820/1440, admin
  unlocks, user signs in. Use `RateLimiting:Multiplier` carefully: the lock count (5) is not multiplied, only the IP limit.

### Staging seed and rollout

Seed: a few older successful logins (`LoginAttempts` rows for the seeded staff) and one **locked** cashier-like account (a
believable second cashier, for example "Ana Reyes") with five recent failed attempts, so the Locked badge, filter and Unlock
button have data the moment staging deploys. The password still comes from `STAGING_SEED_PASSWORD`. The seed is safe to run
twice (the reset empties `LoginAttempts` first). Rollout: script on the real DB, dbsync, then API deploy; nothing changes for
users until they mistype. No setting to switch it on or off (always on). Tell the shops once: five wrong passwords lock the
account for 15 minutes and the owner can unlock.

---

## A3. Refunds with reasons

### Goal

Today a refund is "any order-taker, whole order, free-text note". Keep the whole-order behaviour but make the **why** a
shop-managed list, make the **record** structured and reportable, and prepare for approval (A2).

### Rules

1. **Reason required** on every refund of a Completed order. Cancelling a Pending order may pick a reason but does not have to
   (nothing was paid). A reason can say "note required" (like waste reasons): "Other" always does.
2. **Default reasons** per shop (seeded by the script for existing shops and by the shop creation template for new ones, the
   way waste reasons are): Wrong order made, Customer changed their mind, Quality or taste complaint, Spilled or dropped,
   Duplicate or wrong charge, Payment problem, Other (note required). Each has an `AppliesTo` (cancel, refund, or both) so the
   cancel dialog shows a shorter list. Names are editable; system rows can be deactivated but not deleted.
3. **Refund amount** = the order total as the API computes it (`OrderMetrics.ComputeOrderTotal`, after promotions and
   Senior/PWD). Question 5 covers tips. The amount is saved on the refund record at refund time so later price changes never
   rewrite history.
4. **Stock:** unchanged (the not-returned-lines question stays and feeds `OrderStockWasted`). The refund record keeps how many
   lines were not returned.
5. **Whole order only in Release A** (Question 2). The table is built so partial refunds can be added later without a rewrite.
6. `Orders.Note` still gets the note text (the Voided Orders report, order details and receipts already read it), so nothing
   downstream breaks; new code reads the structured record first.

### Data (script `tools/sql/20270107_add_refund_reasons_and_order_refunds.sql`)

- `dbo.RefundReasons`: `Id`, `TenantId`, `Name nvarchar(80)`, `RequiresNote bit`, `AppliesTo tinyint` (1 cancel, 2 refund,
  3 both), `SortOrder int`, `IsActive bit`, `IsSystem bit`, `CreatedAt/By`, `UpdatedAt/By`. Unique index on `(TenantId, Name)`
  (filtered to active like the waste reasons). Tenant query filter and `TenantId` stamping like every shop table.
- `dbo.OrderRefunds`: `Id`, `TenantId`, `BranchId`, `OrderId` (FK), `Kind tinyint` (1 cancelled, 2 refunded), `ReasonId` (FK
  null for old rows and for cancels with no reason), `ReasonName nvarchar(80)` (copied so a renamed reason keeps the old
  wording), `Note nvarchar(500) null`, `Amount decimal(18,2)`, `TipsAmount decimal(18,2) null`, `PaymentMethodId int null`
  (how the money goes back; defaults to the order's), `LinesNotReturned int`, `RequestedBy uniqueidentifier`, `RequestedAt`,
  `ApprovedBy uniqueidentifier null`, `ApprovedAt datetime2 null`, `ApprovalMode tinyint` (0 none needed, 1 direct permission,
  2 on the spot, 3 remote request), `VoidRequestId null` (A2), `CreatedAt`. Index on `(TenantId, BranchId, CreatedAt)` and a
  unique index on `(OrderId)` for now (dropped when partial refunds arrive).
- **Backfill (idempotent, never overwrites):** one `OrderRefunds` row for every existing Cancelled/Refunded order, with
  `ReasonName = N'Not recorded'`, `Note = Orders.Note`, `Amount` computed by the script from the order lines is **not** safe
  in SQL (promotions, Senior/PWD, add-on overrides), so the backfill leaves `Amount` null for old rows and the report computes
  the amount from the order as it does today. New rows always have an amount. (Make `Amount` nullable for that reason.)
- Permissions added in the same script (see A2 for the role grants): `refundreasons.read`, `refundreasons.manage`.
- dbsync after the script, scaffold output kept as generated; the cloud scaffold is not the source of truth.

### API (Features/Orders and Features/Refunds)

- `GET /api/refund-reasons?includeInactive=&appliesTo=` (`refundreasons.read` or `orders.write`, so the cashier's dialog can
  load it), `POST`, `PUT /{id}`, `PATCH /{id}/deactivate|restore` (`refundreasons.manage`). Same shape as
  `StockWasteEndpoints` waste reasons. Audit: `RefundReasonCreated/Updated/Deactivated/Restored`, entity `RefundReason`.
- `PATCH /api/orders/{id}/void` request becomes `{ reasonId, note, notReturnedLineIds, approval? }`. Old calls that only send
  `note` still work for one release (reason null is allowed for cancels, refused for refunds: "Choose a reason."), so a POS that
  has not updated yet is not broken; offline-cached PWA versions auto-update already.
- `VoidOrderHandler` is split: the status claim, stock, chat line, notifications and audit stay in one `OrderVoider` service
  that both the direct call and the A2 approval path use, so the rules live once. It validates the reason (active, applies to
  this kind, note present when required), writes the `OrderRefunds` row inside the same transaction, and adds Reason, Amount
  and approval details to the `OrderVoided` audit entry.
- `OrderDto` gains `refund` (reason, note, amount, by, approved by, when). Voided Orders report rows gain Reason (structured
  first, old note as fallback), Approved by and Amount; Excel/PDF exports follow.
- Calculations: `WTF.Calculations/Orders/RefundRules` holds "what is refundable" (status check, amount, tips decision) with
  tests in `WTF.Tests`. If it has any arithmetic the POS also needs for a preview, it gets an Angular copy in
  `shared/calculations` and cases in `calculation-cases.json`. The preview "Refund ₱X to the customer" on the dialog uses the
  order total the API already returned, so no new calculation is expected on the Angular side.

### UI

- **Refund dialog** (replaces the modal in `order-details`; the cancel dialog in the order editor shares the same shared
  component `refund-order-dialog` so both look and behave alike): Reason (select, required for a refund), Note (textarea,
  required when the reason says so), the existing "not returned to stock" lines, a plain line "Give back ₱X by Cash", and the
  Refund Order / Cancel buttons. Confirm style and 200ms ease-out animation as the other dialogs. Validation messages under the
  field. Works 375/820/1440 (full-screen sheet on 375, centered dialog from 820).
- **Order details:** a "Refunded" box like the existing "Overridden" box: reason, note, amount, who, who approved, when.
- **Management > Refund reasons** (new hub card and page `/management/refund-reasons`, permission `refundreasons.read`): a
  copy of the waste-reasons list and editor (sortable columns, filters drawer with Active/Inactive and Applies to, mobile
  bottom bar action "Add reason", "Discard Changes?" on back from the editor). Route in `app.routes.ts`, entry in
  `AppRoutes`, hub config, route and role snapshot specs.
- **Reports:** the Voided Orders report keeps its place under Reports and gets the new columns and a reason filter in its
  filters drawer; a summary "by reason" strip on top (count and amount). If Daily Close lists refunds, add the reason count
  there only if it is already a row; otherwise leave Daily Close alone.

### Multi-tenant, branch, plan, offline

Tenant: every new table carries `TenantId` and the filter; new shops get the default reasons from the shop template. Branch:
`OrderRefunds.BranchId` is the order's branch; the report follows the branch switcher like other reports; reasons are shop-wide
(not per branch). Plan: **all plans** (no new `PlanFeatures` key; the Management card is not plan-gated). Offline: the reasons
list is part of the cached catalog the POS already loads (add it to the catalog sync so the dialog can render offline), but the
refund itself needs the server, as it does today (Question 4 asks whether to queue refunds).

### Tests

- .NET: `RefundRulesTests`; `VoidOrderHandlerTests` / `VoidOrderDatabaseTests` extended (reason required for refund, optional
  for cancel, note-required reason, inactive reason refused, inapplicable reason refused, row written once, amount stored,
  double refund still refused, stock waste path unchanged); `RefundReasonHandlerTests` (create/rename/deactivate, duplicate
  name, tenant isolation); report handler test for the new columns; endpoint validation and route table snapshots.
- Angular: dialog spec (required reason, note rules, amount line), order-details spec update, refund-reasons list/editor specs
  (copy the waste-reasons specs), report spec.
- Playwright: refund with each reason type at 375/820/1440, see the box on order details and the row in the report; manage
  reasons; Discard Changes dialog on back.

### Staging seed and rollout

Seed: the default reasons for the demo shop, plus about 6 refunds and 3 cancels across the last two weeks with believable
reasons and notes ("Iced latte was made with whole milk, customer is lactose intolerant", "Customer left before the order was
ready"), amounts computed with `WTF.Calculations`, spread over cashiers and both seeded branches. Rollout: script, dbsync, API
deploy, POS deploy. Old orders show "Not recorded" as the reason.

---

## A2. Manager approval for voids

### Goal

A cashier cannot quietly cancel or refund a sale. They ask, a manager says yes, and the record shows both names. Typical shop
case: the owner is not at the counter, so approval must work from the owner's own phone as well as at the counter.

### Permissions (added to `PermissionCatalog`, `SystemRolePermissions`, policies)

| Key | Meaning | Default roles |
| --- | ------- | ------------- |
| `orders.void.direct` | Cancel or refund without asking | Owner, Admin |
| `orders.void.approve` | Approve other people's void requests and type a manager password on the spot | Owner, Admin |

Cashier has neither, so with approval switched on a Cashier must ask. Custom roles: the script grants both keys to every role
that already holds `orders.override` (the same "can correct completed orders" trust level), and nothing else. Same pattern as
`20261201_audit_senior_pwd_role_grants.sql` (audit entries for the grant). The role and route snapshot tests are updated.

### Shop setting

`TenantSettings.VoidApprovalMode tinyint NOT NULL DEFAULT 0` (script `tools/sql/20270108_add_void_approval.sql`): **0 Off**
(today's behaviour, every order-taker can void; existing shops are not changed by the deploy), **1 Refunds** (refunding a
Completed order needs approval), **2 Refunds and cancels** (cancelling a pending order needs it too). Plus
`VoidRequestExpiryMinutes int NOT NULL DEFAULT 720` (12 hours). Edited in **Management > Shop** next to the other shop
switches (it already holds `SeniorPwdEnabled` and `VatRegistered`; permission `brand.manage`), also in the POS catalog sync so
the cashier's screen knows which buttons to show, and with the "relogin" caveat avoided by reading it fresh from the catalog.

A person needs approval when the mode says so **and** they lack `orders.void.direct`. Nobody can approve their own request;
the approver must be a different, active person of the same shop who holds `orders.void.approve` and can work in the order's
branch (`BranchScope` / `UserBranches`, as the notification audience already checks).

### Two ways to approve

**1. On the spot ("Manager is here").** The refund dialog shows a second step: manager username and password
(`manager-approval-dialog`, a small shared component, password field like the login page's, never saved by the browser). The
credentials go in the same void request (`approval: { username, password }`, TLS only). The server checks them with the same
lockout counter as the login (A1; key is the manager's username), then checks active, same shop, `orders.void.approve`, branch
access, not the requester. The password is never written to the audit log, a log line or the request record. Wrong password
counts as a failed attempt and returns the same generic error ("The manager name or password is wrong, or they cannot approve
this."). Needs internet. Why a password and not a PIN: it reuses a secret that already exists (no new credential to store or
leak); a short PIN would need its own hashing and lockout and is the "staff PIN switch" idea, left for later (Question 3).

**2. By request ("Ask a manager").** The cashier sends the request; the dialog closes and the order shows "Waiting for manager
approval" with a **Cancel request** button.
- `POST /api/orders/{id}/void-requests` (needs `orders.write`; body: reason, note, not-returned lines) stores the request and
  tells every `orders.void.approve` holder who works in that branch (`INotificationAudience`, push plus bell, kind
  `VoidRequested`, new always-on group `approvals`). The row's `SubjectId` is the **order** and its path is the request list
  (`/orders/attention/void-requests?request=<id>`), so the bell reads the order's branch the way it does for order rows,
  switches the approver to that branch through `RecordNavigationService` and opens the list there. Wording comes from
  `WTF.Calculations/Orders/VoidAlertRules` (push, bell row, seed). One open request per order (filtered unique index); asking
  again returns the open one.
- Approvers see it in **Orders > Needs attention** (new fourth kind "Void requests" with a count, next to awaiting, held and
  unsynced; `NeedsAttentionService` gets a `voidRequests` signal and the same 60 second poll plus SignalR refresh) and on the
  order's details. The list page `features/orders/void-requests` follows the held-orders page: sortable columns (order, branch,
  requested by, reason, amount, age), filters drawer (status, branch, requested by), mobile cards at 375, row opens a dialog
  with the order lines, reason, note, requester, and **Approve** / **Reject** (reject asks for a short decision note).
- **Approve runs the void on the server right then** (through the same `OrderVoider`), so the cashier's phone does not need
  to be online or open; the record gets `ApprovedBy`, mode 3. On **approve** the requester already hears it from the normal
  order alert (the void sends "Order Refunded" or "Order Cancelled" through `SendOrderStatusChangedAsync` to everyone but the
  approver), so no second alert is added. On **reject** (and when a request goes stale) the requester gets a bell row and push
  ("Refund for order #231 was not approved: reason"), kind `VoidDecided`, `SubjectId` the order, path the order details, branch
  from the order. SignalR refreshes the order in both cases.
- **Stale requests:** if the order changed after the request (status changed, overridden, voided by someone else), the approve
  action shows "This order changed. Ask again." and the request becomes `Stale`. Requests past the expiry are `Expired` and
  cannot be approved. The requester or any approver can cancel an open request.
- Remote approval for **cancels** in mode 2 works the same way (kitchen "stop making" push still fires when the void finally
  runs, not when it is requested).

### Data (script `20270108_add_void_approval.sql`)

`dbo.VoidRequests`: `Id`, `TenantId`, `BranchId`, `OrderId` (FK), `Kind` (cancel/refund), `ReasonId`, `ReasonName`, `Note`,
`NotReturnedLineIds nvarchar(max)` (JSON list of line ids), `OrderTotal decimal(18,2)` (snapshot to detect change),
`OrderUpdatedAt datetime2 null` (snapshot, same purpose), `Status tinyint` (0 open, 1 approved, 2 rejected, 3 cancelled,
4 expired, 5 stale), `RequestedBy`, `RequestedAt`, `DecidedBy null`, `DecidedAt null`, `DecisionNote nvarchar(200) null`,
`ExpiresAt`. Indexes: filtered unique `(OrderId) WHERE Status = 0`; `(TenantId, BranchId, Status, RequestedAt)`. Also adds the
two permission keys' role grants and `OrderRefunds.VoidRequestId` FK if A3 ran first (the column exists from A3 as a plain
guid; A2's script adds the FK; scripts stay idempotent and none edits an older script). Expiry is evaluated on read and on
approve (no background job needed); a status is written to `Expired` lazily when seen.

### API summary

`POST /api/orders/{id}/void-requests`, `GET /api/orders/void-requests?status=&branchId=` (paged, `orders.void.approve` or the
requester's own), `GET /api/orders/void-requests/count` (for Needs attention), `POST /api/orders/void-requests/{id}/approve`,
`/reject`, `/cancel`. The by-id reads and the approve/reject/cancel calls find the request in any branch the person may use
(filter off, allowed branches checked, the same code shape as `GetOrderByIdHandler`), because a bell row can open a request
from another branch; the list itself follows the branch switcher. `PATCH /api/orders/{id}/void` takes the on-the-spot `approval`. Each is branch-scoped like other order
routes (`ICurrentBranch`), tenant-filtered, and added to `RouteTableTests`. The existing void route still works for people
who may act directly (and for everyone when the mode is Off). When approval is required and none is sent the response is 403
with `{ code: "approval_required" }`, so the POS can open the right dialog even if its cached setting was stale.

Audit actions (appended): `OrderVoidRequested`, `OrderVoidApproved` (details: approver, mode), `OrderVoidRejected`,
`OrderVoidRequestCancelled`, `ManagerApprovalFailed` (on-the-spot wrong credentials; names the typed manager username only if
that user exists, never the password). Entity type `VoidRequest`. The final `OrderVoided` entry carries requester, approver,
mode and reason, so one row answers "who voided this and who allowed it".

### UI summary

1. Order details / order editor: the Refund Order or Cancel Order button stays for everyone with `orders.write` (so nobody
   wonders where it went). In the dialog the confirm area changes by person and setting: direct holders see **Refund Order**;
   others see **Manager is here** and **Ask a manager**; when a request is open, the button area shows the waiting state and
   **Cancel request**.
2. Offline: both approval ways need the server. When offline the two buttons are disabled with the line "Refunds need an
   internet connection" (same wording as the existing offline messages). Queuing a refund request offline is not planned
   (Question 4).
3. Needs attention page and the sidebar/bell badge include open void requests for approvers. Bell rows and push taps for void
   requests open through `RecordNavigationService` (branch switch included); the request list page also calls
   `switchForRecord` when opened by a pasted link to a request of another branch.
4. Users and roles screens list the two new permissions (roles editor reads the catalog, so no new UI).
5. All new dialogs and lists are checked at 375/820/1440 by eye and by screenshot, with 200ms ease-out.

### Multi-tenant, branch, plan, offline

Tenant: tables filtered, approver lookup restricted to the caller's shop (a username of another shop gets the generic
failure). Branch: requests belong to the order's branch; only approvers who can work there are notified or accepted; the
Needs attention list follows the branch switcher (All branches shows branch chips, as orders do). Plan: **all plans**
(Question 6); the push-based path works wherever push is set up and falls back to the in-app list. Offline: online only.

### Tests

- .NET: `VoidApprovalRulesTests` (in `WTF.Tests`; the "does this person need approval" rule lives in
  `WTF.Calculations/Orders/VoidApprovalRules`: mode x permission x kind); handler tests for direct, on-the-spot (wrong
  password counts toward the lock, locked manager refused, self-approval refused, other-shop manager refused, other-branch
  manager refused), request/approve/reject/cancel/expire/stale, double approve race (second gets "already voided"), audit
  contents, notification audience; database tests for the unique open request; route and role snapshot updates.
- Angular: dialog specs for each person type, needs-attention count, void-requests list spec, offline disabled state.
- Alert wording tests next to `OrderAlertRulesTests` (`VoidAlertRulesTests`, `SecurityAlertRulesTests`), a bell spec like
  `bell-links.spec.ts` for a request row in another branch, and database tests guarded by the new `SqlServerAvailability` helper.
- Playwright (two browser contexts, one cashier one manager, separate ports and tag, throwaway DB, at least 3 workers): cashier
  asks, manager approves from the Needs attention list, cashier sees the result; on-the-spot approval with right and wrong
  passwords; the lock after 5 wrong manager passwords; 375/820/1440.

### Staging seed and rollout

Seed (follows the seed conventions on main: bell rows are written with the shared alert wording class, order and request rows
are spread over the seeded branches, and some rows sit in a branch other than the default so the bell's branch switch shows on
demo): set `VoidApprovalMode` to **1 (Refunds)** for the demo so the flow is easy to show; users `cashier` (no
void permissions), `manager` and `admin` (can approve) already exist. Seed one open request from the cashier on a completed
order (so Needs attention shows a count and Pogi can approve it live), one approved and one rejected request in the list, and
refunds in the A3 data that show "approved by Manager". Dates fall in the last days so the list looks alive. Rollout: scripts,
dbsync, API, POS; mode defaults to Off so nothing changes in production until a shop's owner turns it on in Shop settings.
First production shop: turn it on together with the owner and walk the cashier through both buttons.

---

## Shared decisions across the slices

- **Audit trail:** every sensitive step writes an `AuditLog` row (list above); the Audit Logs filter drawer and exports pick up
  the new actions with no extra work, only `AuditAction` and `AuditEntityType` additions.
- **Notifications:** two new always-on groups, `security` (A1) and `approvals` (A2, requests and decisions). They are listed on
  the Alerts page like Subscription and Held orders ("Always on"), because money and security alerts cannot be muted. Push and
  bell go through `INotificationAudience` only. Alert wording lives in `WTF.Calculations` classes shared by push, bell and seed
  (see "Update 9 Dec 2026"), and every row is opened through `RecordNavigationService`.
- **Calculations rule:** the three decisions (lockout, refundable amount, needs approval) are pure code in
  `WTF.Calculations` (`Security/LoginLockoutRules`, `Orders/RefundRules`, `Orders/VoidApprovalRules`), tested in `WTF.Tests`.
  None needs an Angular twin; the POS asks the API, which keeps the API the authority.
- **Styles:** shared components (`refund-order-dialog`, `manager-approval-dialog`), POS button classes, filters drawer on every
  list, sortable column headers, confirm dialogs, "Discard Changes?" on editor back, mobile bottom bar actions, 200ms
  ease-out, 375/820/1440 checked visually.
- **SQL order and process:** `20270106_add_login_attempts.sql`, `20270107_add_refund_reasons_and_order_refunds.sql`,
  `20270108_add_void_approval.sql` (dates only need to sort after `20270105`; adjust if others land first). Each is idempotent,
  run on the real DB `.\SQLEXPRESS` first, then `tools\dbsync.bat`, scaffold output kept as generated, no older script edited.
  The reset script's table lists get the new tables (all three are emptied; none holds fixed setup except the default
  reasons, which the seed and the shop template create). Production runs the scripts and dbsync in the "Deploy SQL Scripts
  (Production)" job on a tag.
- **Docs to update when built:** this file's status, the table in `docs/ROADMAP.md`, `docs/roadmap/role-based-access.md` (two
  new keys), `docs/roadmap/audit-log.md` (new actions), `docs/roadmap/order-override.md` unchanged.

## Build phases

1. **A1** (about 1 session): rule + table + handler + endpoint + limiter, login countdown, users Locked badge/filter/Unlock,
   notification, tests, seed, Playwright.
2. **A3** (about 1.5 sessions): table + reasons + backfill, shared refund dialog, order details box, reasons management page,
   report columns, tests, seed, Playwright.
3. **A2a** (about 1 session): permissions, mode setting, on-the-spot approval, `OrderVoider` refactor if not done in A3.
4. **A2b** (about 1.5 sessions): requests table, endpoints, Needs attention kind, list page, notifications, tests, seed.
5. Final pass: all three at 375/820/1440, both staging users flows, docs, release notes.

A1 and A3 can be built by two threads at once on separate branches (they touch different files except the audit enums and
`AppRoutes`, so merge the second with a rebase). A2 starts after both.

## Open questions (each with my recommendation)

| # | Question | Recommendation |
| - | -------- | -------------- |
| 1 | When a user is locked, should their already signed-in devices be signed out? | **No.** A lock only blocks new sign-ins, so a cashier mid-shift is not cut off by a stranger's guesses. Signing out stays a separate admin action (deactivate user does it today). |
| 2 | Partial refunds (one drink of three) in Release A? | **No, whole order only.** Partial refunds change what a "sale" is in `SalesRules`, the reports, Senior/PWD and promotion splits, so they deserve their own plan. The data model (`OrderRefunds`) is built so they can follow. |
| 3 | Manager approval by password only, or also a short PIN? | **Password only now.** No new secret to store, and A1's lockout protects it. A PIN belongs with the "staff PIN switch" idea; add it later as a faster way to approve. |
| 4 | Queue refunds or approval requests while offline? | **No.** A refund moves money and stock, and the order may already be changed by someone else. Show "needs internet" instead. Revisit only if shops report long outages at the counter. |
| 5 | Does a refund give back tips? | **Yes, give back everything the customer paid** (order total plus tips), stored in `OrderRefunds.TipsAmount`. Reports keep subtracting only the order total as today; tips for a refunded order already do not count as tips. If Pogi prefers tips are kept, the dialog line just changes. Needs the accountant's view only if tips are shared with staff by payroll. |
| 6 | Plan gating for approval and refund reasons? | **No gating, all plans.** They are safety features; gating them would punish small shops that need them most. Revisit only with the billing work. |
| 7 | Should cancelling a Pending order need approval? | **Not by default.** The shop chooses (mode 2). Nothing was paid and the kitchen push already warns the kitchen. |
| 8 | Lock length and attempts: 5 wrong in 15 minutes, locked 15 minutes? | **Yes**, same as the Platform Admin lock. Locks do not grow with repeats in Release A. |
| 9 | Per address limit of 20 per minute OK? | **Yes.** One shop router can have 5 cashiers signing in at opening time; 20 per minute leaves room and still stops scripts. |
| 10 | Remote approval expiry: 12 hours? | **Yes**, editable in Shop settings (`VoidRequestExpiryMinutes`). A request older than a shift is probably a forgotten one. |
| 11 | Who is told about a request: every approver of the branch? | **Yes**, all `orders.void.approve` holders who work in that branch; the first to decide wins and the others see it as decided. |
| 12 | Default for existing shops: approval Off? | **Yes, Off** (`VoidApprovalMode = 0`) so a deploy never changes how a shop works; the demo (staging) runs mode 1. |
| 13 | Give both new permissions to custom roles that hold `orders.override`? | **Yes**, and nothing else; Owner gets everything automatically. The script writes audit entries like the Senior/PWD grant script. |
| 14 | Check what address the API sees behind the host (forwarded headers) before building A1 | **Do it as step one of A1** on staging; add trusted forwarded headers only if the proxy address shows. |
| 15 | Refund slip / receipt for the customer | **Leave for the printing plan** (`receipt-and-kitchen-printing`): the refund record has everything a slip needs. |

## Risks worth knowing

- Locking by username lets someone annoy a known cashier by typing wrong passwords. The lock is short, the owner is told, and
  an admin unlocks in one tap. Locking by username plus address would stop this but let a guesser rotate addresses, which is
  worse.
- The on-the-spot approval sends a manager password from a cashier's device. It is over TLS, never stored or logged, and
  counted by the lockout; the alternative (remote request) exists for managers who do not want to type their password on a
  shared tablet, and a PIN is the later improvement.
- Refund reason lists are per shop and editable: reports by reason only compare within a shop (`ReasonName` is copied so renames
  keep history readable).
- Dates of the SQL scripts above are placeholders; pick the next free date when building, and never reorder an applied script.
