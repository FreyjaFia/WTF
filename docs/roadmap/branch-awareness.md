## Branch awareness: items, purchase orders, stock transfers, notifications [Built on branch release-b-branch-awareness, 13 Dec 2026, not merged]

**Status (13 Dec 2026).** Built on `release-b-branch-awareness` (on top of `release-b-foundation`). Needs `tools/sql/20270109_add_item_branch_stocked.sql` and `20270110_add_notification_branch.sql` run on the real DB, then `tools\dbsync.bat` (the cloud scaffold is not the source of truth). Every open question below was answered with its recommendation; the list is in the build report. Not built: the item-list GROUP BY rewrite (only expression-level changes were made), and the product editor ingredient warning.

SQL numbers used: 20270109 (`ItemBranchStocks.IsStocked`, default 1) and 20270110 (`Notifications.BranchId`, backfill of unread rows and the last 30 days, purchase order branch index). New endpoint: `PUT /api/items/{id}/stocked-at`. New alert group: Stock transfers (`StockTransferred`).

Based on `release/release-a` (v1.24.0 plus Release A: login lockout, refund reasons, void approval). Docs only, nothing built. Replaces the 9 Dec 2026 draft; the corrections to that draft are in the first section. Part of the next release (the label, B or other, is Question 11).

Why: the bell opened an order from another branch and showed "Order not found". Orders were fixed. The same gap is still there for purchase orders, transfers and stock alerts, and items cannot say "we do not carry this at BGC".

### 1. What the code really does today (checked 12 Dec 2026 on `release/release-a`)

The 9 Dec draft was written before this check. Four things in it were wrong or already done:

| Draft said | Code says | Effect on the plan |
| --- | --- | --- |
| Transfers have sent, arrived and rejected steps | `StockTransfer` has no status. `CreateStockTransferHandler` debits the sender and credits the receiver in one transaction and writes a `TransferOut` and a `TransferIn` movement | There is no "sent" or "rejected" notification to make. One new "stock arrived" message for the receiving branch (Question 3). In-transit transfers are a separate feature (Question 5) |
| The bell only calls `navigateByUrl` | The bell calls `RecordNavigationService.open(path, branchId)`, which calls `BranchService.switchForRecord(branchId, path)` first. The same service handles Alerts rows and push taps. Orders, the order editor and void requests already use it | No new switch logic. Only fill `branchId` for more kinds and add the by-id lookups |
| Notifications have no branch at all | `NotificationDto.branchId` exists and is filled only for order kinds, by `NotificationHandlers.BranchesOfOrdersAsync` (a query on every list). Stock alerts keep `branchId` inside the `Data` JSON. The push payload has `type, kind, path, subjectId` and no branch | Add a real column so every kind carries it and the list needs no extra query (section 4) |
| A branch hint with the branch name is shown when the person may not use the branch | That would confirm a record exists in a branch the person cannot see | Not-allowed and missing look the same (section 6) |

Facts the design relies on:

- `ItemBranchStocks` already has a row for every item in every branch (`StockBranchRows.AddItemAsync / AddBranchAsync`, quantity 0 where nothing is held), unique on `(ItemId, BranchId)`. So "has a row" cannot mean "carried here". It needs a flag.
- `PurchaseOrders.BranchId` is NOT NULL, indexed (`IX_PurchaseOrders_BranchId`), and the order number is unique per shop (`sp_getapplock "PurchaseOrderNumber:<tenant>"`). A receipt uses the order's branch (`RecordStockReceiptHandler`). But `PurchaseOrderMapping.LoadAsync` goes through the branch filter, so an order of another allowed branch returns not found, and the purchase order DTOs carry no branch.
- `StockTransfers` has `FromBranchId` and `ToBranchId`, both indexed with `CreatedAt DESC`, and a global filter that shows a transfer when either side is visible. The page is one list with an inline form, no detail page, and the paged handler applies "sent" and "received" only when a branch is active.
- Branch scope: `BranchScopeMiddleware` reads `X-Branch-Id` (`all` is read only, bad value 400, not allowed 403). `CurrentBranch` exposes `AllowedBranchIds`, `VisibleBranchIds`, `ActiveBranchId`. `GetOrderByIdHandler` shows the pattern for an any-allowed-branch lookup: `IgnoreQueryFilters([BranchFilterName])` then `Where(o => !filterByBranch || allowed.Contains(o.BranchId))`.
- The service worker `firebase-messaging-sw.js` `notificationclick` uses only `data.path` and has no branch handling. A web push tapped while the app is closed never switches branch.
- Existing slow spots this work touches: `StockAlertService.EvaluateAsync` (per call: a branch-label query, per item an item query and a stock row query), `StockAlertReminders` (a label query per row), and the stock filters and sort in `GetPagedItemsHandler` (several correlated subqueries over `ItemBranchStocks`).
- The Sold at card (product editor) is inline markup, not a shared component. Item editor has no branch code. Pickers for receiving, counts, waste, purchase orders and reorder all call `InventoryService.getInventoryItems()` and follow the branch only through the `X-Branch-Id` header and the reload on switch.
- Inventory items and per branch stock are not cached offline (Dexie `catalog` caches the menu by branch). Stock screens need the network.

### 2. Goals and what stays the same

Goals: (a) an item can be marked carried or not carried per branch, and every stock screen respects it; (b) every notification and link to a branch record switches to that branch, from the bell, a push, the Alerts page and a pasted link; (c) purchase orders and transfers show and filter by branch; (d) nothing changes for a shop with one branch, and nothing changes at deploy for a shop with several (every row starts as carried).

Stays shop-wide: products (they have their own "Sold at"), categories, add-ons, customers, suppliers, promotions, users. Sales still work everywhere (rule in section 3, item 9).

### 3. Design

**1. Item "Stocked at"** (the new column `ItemBranchStocks.IsStocked bit NOT NULL DEFAULT 1`).

Meaning: *not stocked here = not tracked here.* The row stays (history, movements and reports keep working, and re-ticking brings it back with its old settings), but the branch does not count it. Behaviour by place:

| Place | When the item is not stocked at the branch |
| --- | --- |
| Stock alerts and reminders | `EvaluateAsync` skips it, reminders stop, and any open alert for it is closed (marked read and `LastAlertStatus` reset) when it is unticked |
| Reorder list, suggested orders, par total | Left out of the branch, and left out of the shop-wide sums (`ReorderRules.ParTotal` takes only stocked rows) |
| Pickers: receiving, purchase order lines, count sheet, waste, stock adjust, transfer lines | Hidden. A count sheet is made from stocked rows only |
| Stock list, item list | Hidden by default under one branch. A "Not stocked here" switch in the filters drawer shows them greyed. Under All branches they show with a "Stocked at" chip |
| Item details "By branch" | Row greyed with "Not stocked" and no quantity or settings card |
| Item opened by link at a branch that does not carry it | Opens read only with a banner: "Not stocked at BGC. See where it is stocked" and, for people allowed, "Stock it here" |
| Sales and recipes (item 9) | Sale never blocked, deduction skipped, no movement, no alert |
| Valuation, COGS, reports | The row is ignored when quantity is zero. A non-zero row cannot exist (unticking is refused while stock remains) |
| Branch close checklist | Unchanged (it already checks quantity) |

Rules (pure code in `WTF.Calculations/Inventory/StockedAtRules`, shared cases in `calculation-cases.json`, Angular mirror in `shared/calculations/branch-stock.ts`):

- At least one branch must stay ticked (an item carried nowhere is an "archive" and that is what the item's active flag is for).
- Unticking is refused while that branch holds a quantity other than zero. Message: "Move or write off the 12 kg in BGC first." with a link to Transfers and Waste.
- Who may change a branch's flag: needs `stock.write` and a right to that branch (Owner and Admin all branches, limited staff only their own, shown with the same "Not your branch" locked state as Sold at). The change is one audit entry `ItemStockedAtChanged` with branch codes before and after.
- Re-ticking a branch is safe and keeps levels, par and cost for that branch.
- New items: all branches ticked. New branches: every item ticked (same as today); a shop can untick afterwards.
- A transfer into a branch that does not carry the item ticks it there automatically, after a confirm line in the form ("BGC does not stock Cold Brew Keg yet. Stock it there?"). Audited. Uses the existing one-write exception for transfers (`AllowWritesTo`).

**2. Notifications carry the branch.** New nullable `Notifications.BranchId` (no cascade). Every producer sets it: stock alerts and reminders (the branch they already put in `Data`), waste review, order kinds (the order's branch), void requests, and the new transfer message. `NotificationDto.branchId` reads the column; old rows fall back to the existing order lookup so they keep working. The column removes the per-list query for orders. On read, a `branchId` the person may not use is returned as null, so it is never a hint.

**3. Push carries the branch too.** `PushNotificationService.SendNotificationAsync` adds `branchId` to the payload. The app already reads it (`push-notification.service.ts` lines near 192 and 280). The service worker gets the missing part: it opens `path` with `?wtfBranch=<id>`; at startup `BranchService` reads that query, runs the same guards as `switchForRecord` (multi-branch, not All, not already active, branch open and in "mine", online, the 5 second loop guard), switches and strips the parameter from the URL. The server never trusts the parameter; it only ever picks one of the person's own branches, and the API still checks `X-Branch-Id`. Only paths that start with a single `/` are opened (hardening for `navigateToPath` and the worker, see section 6).

**4. By-id lookups find any allowed branch.** `GET /api/purchase-orders/{id}`, `GET /api/stock-transfers/{id}` and `GET /api/items/{id}` use the `GetOrderByIdHandler` pattern, a shared helper `AllowedBranchLookup` so the rule lives once (`OrderById`, `VoidRequestMapping.InAllowedBranches` and `NotificationHandlers` can move onto it later; not in this slice). The DTOs gain `branchId`, `branchCode`, `branchName`. Lists still follow the switcher. Pages call `switchForRecord(branchId)` after load, exactly like `order-details.ts` does, so a pasted link works.

**5. Purchase orders and transfers show their branch.**
- Purchase orders: branch badge in the detail header always (multi-branch shops), a Branch column and chip in the list only under All branches (same rule as the order list), a Branch facet in the filters drawer under All branches, sortable Branch header (shared `sort-header`). Creating stays in the active branch; creating is blocked under All with the existing "Pick a branch first" notice. Pricing, supplier, numbering unchanged.
- Transfers: the list gets "Sent from" and "Received at" facets, and `?focus=<id>` scrolls to the row and highlights it (ring that fades in 200ms ease-out). The bell for a "stock arrived" message opens `/inventory/transfers?focus=<id>`, switched to the receiving branch.
- New notification kind `StockTransferred` ("Stock arrived at BGC: 3 items from Makati") to people with `stock.read` in the receiving branch, excluding the person who made the transfer. New mute group "Stock transfers" on the Alerts page (default on), same per-group mute as the others. It also adds a bell row.

**6. The bell rule, all kinds** (so the next feature has one table to follow):

| Kind | Branch | Opens |
| --- | --- | --- |
| Order created, ready, void requested/decided | The order's branch | Order or Void requests |
| Stock alert, reminder | The alert's branch | Stock attention list at that branch |
| Waste review | The waste record's branch | Waste review |
| Stock arrived (new) | Receiving branch | Transfers with focus |
| Subscription, platform | None | As today |

**7. Receipts, counts and waste.** Same call, after purchase orders and transfers (Question 2). Receipts are reached from their purchase order, so they get it with item 4. Counts and waste records get the by-id and the page call in the last slice.

**8. Not changed on purpose:** `PoNumber` stays unique per shop (not per branch); the order number prefix per branch stays as built.

**9. Sales and recipes at a branch that does not carry an ingredient.** A sale must never fail because of stock setup. `StockBalance.ApplyAsync` skips an ingredient row whose `IsStocked` is false: no movement, no alert, no negative-stock check. The product editor and the item "Stocked at" card show a warning when a product sold at a branch uses an ingredient that branch does not carry ("Iced Latte is sold at BGC but Oat Milk is not stocked there"), so it is a setup warning, not a block (Question 6). Reports: cost of goods uses the branch cost as today, so profit stays correct.

### 4. SQL (two scripts, expand only, idempotent, no destructive step)

Next number after Release A's `20270108` is `20270109` (check again when building; other plans also want numbers).

`tools/sql/20270109_add_item_branch_stocked.sql`
1. `IF COL_LENGTH('dbo.ItemBranchStocks','IsStocked') IS NULL` add `IsStocked bit NOT NULL CONSTRAINT DF_ItemBranchStocks_IsStocked DEFAULT 1`. Every existing row becomes stocked, so nothing changes at deploy.
2. Index `IX_ItemBranchStocks_TenantId_BranchId_IsStocked` on `(TenantId, BranchId, IsStocked)` INCLUDE `(ItemId, CurrentQuantity)` if it does not exist (stock list, alerts and reorder read exactly these).
3. `StockBranchRows` raw inserts rely on the default, so an old API running against the new column still works.
4. A check only: a count of rows per tenant that would be "carried nowhere" (must be 0); script prints it.

`tools/sql/20270110_add_notification_branch.sql`
1. `Notifications.BranchId uniqueidentifier NULL` plus FK to `Branches` (no cascade) and `IX_Notifications_User_Branch_Created` on `(UserId, BranchId, CreatedAt DESC)` only if the measurement in section 8 shows the list needs it (decide at build; the script has the index behind a comment otherwise).
2. Backfill, best effort and bounded: unread rows and rows of the last 30 days. Order kinds take the order's `BranchId` (join on `SubjectId`), `StockAlert` and reminder rows take `JSON_VALUE(Data,'$.branchId')`. Checked at build against the real `Data` shape. Rows that cannot be matched stay null and keep the old behaviour.
3. Composite indexes that match the new list filters: `IX_PurchaseOrders_TenantId_BranchId_Status_CreatedAt` (name style of 20270107 and 20270108) and a check that `IX_StockTransfers_FromBranch` and `IX_StockTransfers_ToBranch` are enough for the "Sent from / Received at" facets (they are indexed on `CreatedAt DESC` already).
4. Grants: none. No new permission is needed (Question 9). The new notification kind and mute group are code only.

Order of running (matches the dbsync rule): run both on the real `.\SQLEXPRESS`, then `tools\dbsync.bat` on the laptop and keep the scaffold as generated (only true duplicates deleted if the build needs it, and say so). In the cloud the entities `ItemBranchStock.IsStocked` and `Notification.BranchId` are hand-written in scaffold style, the cloud scaffold is not the source of truth. Production runs the scripts and dbsync in the "Deploy SQL Scripts (Production)" job. Both scripts are safe to run before the API deploys and safe to leave if the release is rolled back.

### 5. Style and UI

All screens checked at 375, 820 and 1440 by looking at the screenshots, not only by automated overflow checks. Animations 200ms ease-out, and `prefers-reduced-motion` turns the row highlight and the expand into an instant change. No new colours, no new button styles: POS classes, DaisyUI, shared components. `docs/BUTTONS.md` for button kinds.

Shared component first (slice 1, no behaviour change): pull the Sold at card out of `product-editor` into `shared/components/branch-picker` (`app-branch-picker`). Inputs: rows `{ branchId, code, name, selected, locked }`, mode `all | pick`, label texts, `emptyMessage`. Outputs: `modeChange`, `selectionChange`. It keeps the existing `data-testid`s so `product-editor-sold-at.spec.ts` and the Playwright product specs pass unchanged. The item editor "Stocked at" card reuses it with different texts.

Screens:

| Screen | Change |
| --- | --- |
| Item editor | New card "Stocked at" under Stock Settings, shown only when the shop has more than one branch. Radios "Every branch" and "Only the branches I pick", a checkbox per branch (44px rows on phone), locked rows for branches the person may not use, inline error "Pick at least one branch" and "Move or write off stock in BGC first". Saved with the item; back with unsaved changes asks "Discard Changes?" as every edit page does |
| Item list | Filters drawer gains "Stocked at" (facets per branch, "Not everywhere") and the "Not stocked here" switch. Under All branches a "Stocked at" chip ("All 3", "Makati, BGC"). Header chip uses the shared `badge` |
| Item details | "By branch" list shows the greyed not-stocked rows; "Stock it here" button for people allowed; banner when the item is opened from a link at a branch that does not carry it |
| Purchase orders | Branch badge in header, Branch column/chip and facet under All branches, sortable header |
| Transfers | "Sent from" and "Received at" facets, `?focus` highlight, auto-stock confirm line in the form |
| Bell and Alerts | Branch code chip on stock alert, reminder, waste, order and transfer rows when the shop is multi-branch; the Alerts page group list gets the "Stock transfers" mute row |
| Product editor | Warning under the Sold at card for ingredients not carried at a chosen branch |

Copy (plain, same tone as existing messages):
- "Stocked at" card hint: "Branches that keep this item in stock. Others will not count it or send alerts for it."
- Refused untick: "BGC still holds 12 kg. Move or write it off first."
- Banner: "Not stocked at BGC."
- Not found (all not-allowed and missing cases): "We could not find that record in your branches."
- Transfer confirm: "BGC does not stock Cold Brew Keg yet. Stock it there?"

Accessibility: the picker is a `fieldset` with a `legend`, errors in an `aria-live` region, focus goes to the first checkbox in error, locked rows have an accessible reason, badges are not colour only. The highlight on a focused transfer row also sets `aria-current`.

### 6. Security

- **Tenant isolation:** `IsStocked` lives on an already tenant-filtered row. `Notifications.BranchId` is on a tenant-filtered table, and the FK means a row cannot point to another shop's branch because the writer always takes the id from the record it is about (never from the request). New tests go into `TenantIsolationDatabaseTests` (a user of shop A cannot read a purchase order, transfer or item of shop B by id, and the stock-toggle command cannot touch shop B's rows).
- **Branch permissions:** by-id reads use the allowed branches (not only the active one), writes keep `ApplyBranchRules` and `MayWriteToBranch`. The stocked-at command checks the person's right to every branch it changes, one by one, and refuses the whole change if any is not allowed (no partial save). Closed branches are readable, not writable, as today.
- **No existence leak:** a record in a branch the person may not use answers exactly like a record that does not exist (same status, same body, similar timing since both run the same query). No branch name in the message. The "link to the right branch" idea of the draft is dropped. For allowed branches the switch is silent and the client reloads.
- **Notification read:** `branchId` returned only when it is in the person's allowed branches. Audience queries already select recipients by branch (`NotificationAudience`), so a push for BGC only goes to people with BGC rights; `StockTransferred` uses the same audience with `Permission = stock.read` and `BranchId = receiving branch`.
- **Open redirect and path injection:** `RecordNavigationService`, `navigateToPath` and the service worker open only paths that start with exactly one `/` and no scheme or `//`. The `wtfBranch` parameter accepts a GUID only. Add unit tests with `//evil.example`, `https:`, `javascript:` and backslash variants.
- **Audit:** `ItemStockedAtChanged` and, for the transfer auto-stock, the existing `StockTransferred` entry gains the branches it ticked. No personal data in the notification `Data`.
- **Input limits:** the stocked-at command takes at most the shop's own branch ids, de-duplicates, ignores unknown ids by refusing (400, not silent), and the item list facet takes only GUIDs.
- **Release A fit:** nothing weakens it. Login lockout is untouched (the branch switch reload reuses the stored session; the guard in `navigateToPath` that ensures a session before opening still runs, and an expired session goes to sign-in, not around it). Void approval already checks the manager may work in the order's branch and its notifications go to the approvers of the order's branch; the new column just stores that branch, the same value. Refund reasons are on orders and do not interact. Release A's "approvals" alert group stays always on and gets the same branch chip.

### 7. Coding rules for this work

- Vertical slices: `Features/Items/SetItemStockedAtHandler.cs` (`SetItemStockedAtCommand` above the handler), `Features/Items/DTOs/ItemStockedAtDto.cs`, `Features/Inventory/Purchasing/` and `.../Transfers/` get the by-id changes, `Common/Tenancy/AllowedBranchLookup.cs` (shared helper), `Features/Notifications/NotificationBranchResolver.cs` (one place that says which branch a record belongs to) and `Features/Inventory/TransferNotifications.cs`. Endpoints stay in their `Endpoints/*Endpoints.cs` files, the plan feature `branches` gates the stocked-at and transfer notice code (single-branch shops never see it).
- Pure rules, wording and arithmetic in `WTF.Calculations` (`StockedAtRules`, the par and reorder sums that now ignore non-stocked rows, `TransferAlertRules` for the message, like `VoidAlertRules`), tested in `WTF.Tests` and, where the rule has numbers, listed in `calculation-cases.json` so the Angular mirror proves the same answers.
- Hand-written entities follow scaffold style; no edits to `OnModelCreating`; the stocked-at filter is a query condition, not a global filter, because history and reports must still see the rows.
- C#: file-scoped namespaces, explicit modifiers, braces always, usings sorted A-Z as one list, no summary comments, `dotnet-cs-cleanup` on every touched file, `dotnet build` clean with zero new warnings.
- Angular: standalone components, `inject()`, signals, reactive forms, `protected` for template members, path aliases, no summary comments, shared `app-search-input` and `app-filter-dropdown`, Tailwind v4 syntax. `npx ng build --configuration=development` and lint clean.
- Commits: capitalized imperative subject up to 50 characters, one concern each, linear, authored Alain Elemia. Few commits (about 8), each building and passing its tests.

### 8. Performance

Measure first, then change. Seed a throwaway database with 3,000 items by 5 branches, 20,000 movements and 2,000 notifications and record before and after.

- **Alerts:** `EvaluateAsync(itemIds, branchId)` batches: one query for the branch label (served from `BranchScopeCache`, not a new query), one for items, one for stock rows, one set-based guarded `UPDATE ... OUTPUT` for the status changes, one audience lookup per distinct permission. Target: 4 queries per call whatever the number of items, down from 2 per item plus labels. `StockAlertReminders` gets the same label cache and one query for the rows.
- **Item list:** replace the repeated correlated subqueries in `GetPagedItemsHandler` with one `GROUP BY ItemId` over `ItemBranchStocks` (the new index covers it), projected once and reused by the filter, sort and page. Targets at the seeded size: first page under 300 ms at the API (p95), no more than 3 round trips.
- **Notifications list:** no per-list order lookup for new rows (column). Index only if the plan shows a scan.
- **Purchase orders:** the list takes 300 rows today; keep, add the composite index, project the branch fields in the same query (join on the cached branch list, not a per-row include).
- **Client:** the item picker keeps one request; the stocked-at filter is applied on the server so no extra payload; nothing new is cached offline. The record switch costs one reload, same as the switcher.
- **Load check:** the k6 idea from staging (offered earlier, not started) can run the list and alert endpoints; optional, Pogi decides.

### 9. Tests (no flaky, no skipped, at least 3 workers, throwaway DB only)

.NET (`WTF.Tests`):
- `StockedAtRulesTests` and shared cases: last branch cannot be unticked, unticking with stock refused, re-ticking keeps levels, par sums skip non-stocked.
- `ItemStockedAtDatabaseTests`: alert skipped and open alert closed on untick; reorder and suggested orders skip; count sheet and picker lists skip; sale with an ingredient not carried succeeds with no movement; transfer into a non-carrying branch ticks it and audits; limited user cannot change another branch and nothing is partly saved; whole change atomic.
- `ByIdBranchLookupTests`: purchase order, transfer and item found in any allowed branch, null for not allowed and for missing with identical responses, tenant B cannot read tenant A.
- `NotificationBranchTests`: every kind stores the right branch; DTO returns null for a branch the person cannot use; old null rows still resolve orders; `StockTransferred` goes to the receiving branch audience and not to the sender; mute group respected; push payload has `branchId`.
- `SqlScriptTests` entries for both scripts (run twice, counts same; default makes old rows stocked).
- Query-count tests for `EvaluateAsync` (the batch bound) and the item list.
- Policy and route tables updated for the new routes.

Angular: `branch-picker` spec (modes, locked rows, empty, a11y labels), `product-editor-sold-at.spec.ts` unchanged and green, item editor card spec, item list facet and switch, item details banner, purchase order and transfer pages (`switchForRecord` after load, `?focus`), `record-navigation` path hardening cases, `branch.service` query-parameter switch (guards, strip, loop guard), push service payload, `StockedAt` calculation mirror against `calculation-cases.json`.

Playwright (all three viewports for layout, flows at 1440 and 375, shared `openWorld` fixtures, no fixed waits):
- Bell, Alerts page and a pasted URL open a purchase order, a transfer and a stock alert of another branch and the branch chip changes; not allowed branch shows the generic message and no branch name; All branches and offline do not switch.
- Item not stocked at a branch: no alert, not in pickers, "Not stocked here" switch works, banner by link, "Stock it here".
- Untick refused with stock, then works after a transfer; auto-stock on transfer confirm.
- Limited user sees locked rows.
- Layout specs in the style of `branch-viewports.spec.ts` for the item editor, list chips, purchase order list and transfers, with screenshots saved to the project folder.
- A background push test is not reliable in headless Chrome; cover the worker with a unit test of its click handler and the app side with the query-parameter spec.

### 10. Staging seed (real-looking demo data, safe to run twice, no markers, no passwords)

Makati main, BGC and Quezon City already exist. Add:
- Items not carried at some branches: Cold Brew Keg and Nitro Cartridges only at Makati, Ube Syrup only at Makati and Quezon City, Oat Milk at all three (so the Stocked at chip shows both "All 3" and a partial list).
- One purchase order in each branch (today two orders have no branch set), with believable suppliers and quantities, totals from `WTF.Calculations`.
- Two more completed transfers (Makati to Quezon City: 6 kg of beans and 12 L of milk; BGC to Makati: 2 sleeves of cups) with movements, so the list has data.
- Notifications in a branch other than the default one: an unread stock alert at BGC, a "Stock arrived at Quezon City" message, a waste review at Quezon City. They are stamped newest and carry the branch so the bell switch shows on demo.
- Pogi's demo path: sign in as `manager` on Makati, tap the BGC stock alert, see the branch change and the item open. Accounts and password rules as in `docs/staging-branch-deploy.md`.

### 11. Slices, order and rollout

| # | Slice | Needs | Notes |
| - | ----- | ----- | ----- |
| 1 | Shared `branch-picker`, product editor uses it | none | Frontend only, behaviour identical, existing specs prove it |
| 2 | `20270109` + `IsStocked` entity, `StockedAtRules`, stocked-at API and audit, alert batching, reorder, pickers, count sheet, sale skip, transfer auto-stock | 1 not needed | Biggest backend slice, by-id for items |
| 3 | Item editor, list, details UI, product warning | 1, 2 | Screens and viewport shots |
| 4 | `20270110`, `Notification.BranchId`, resolver, all producers, push payload, `StockTransferred` kind and group, Alerts page, service worker and query parameter, path hardening | none | Parallel with 2 and 3 |
| 5 | By-id for purchase orders and transfers, DTO branch fields, list chips, facets, `?focus`, pages call `switchForRecord` | 4 | |
| 6 | Counts and waste by-id and switch (Question 2) | 5 | Can slip |
| 7 | Performance measure and index decisions, seed, docs and roadmap status, Playwright specs and screenshots | all | One last pass, whole suite once |

Slices 1, 2 and 4 can run as parallel threads on separate branches (replayed linear onto one release branch, as with Release A). Rollout: SQL first (safe, expand only), then API and web together; old app versions ignore the new fields (`branchId` is optional in the DTO and a missing flag counts as stocked). No feature flag is needed because the screen is hidden for single-branch shops and every row starts stocked. Rollback: redeploy the previous build; the columns stay, nothing reads them. Android users get the web code change with the next app update; the worker change applies on the next web visit. Update `docs/ROADMAP.md` and this file's status after each slice.

Dropping `Items.CurrentQuantity` and `LastAlertStatus` (reminder in memory) stays a separate later step and must not be combined with these scripts.

### 12. Risks

| Risk | Plan |
| ---- | ---- |
| Unticking hides stock people still need | Refused while stock remains; hidden rows come back by re-ticking with all settings |
| A reload loop between link and switch | Existing 5 second guard stays; the new query parameter uses the same guard and is stripped after use |
| Old notifications without a branch | Fall back to the existing order lookup; backfill is best effort |
| Alert batching changes who is notified | Keep the existing recipient rules (`stock.read`, falling back to `stock.write`) and cover with the existing alert tests plus new ones before refactoring |
| Two releases take the same SQL number | Check `tools/sql` on the release branch before naming the script |
| Reorder shows a different total than the branch | Both use the same `StockedAtRules`; the PO from reorder is created only in a real branch |
| Large shops with many items by many branches | Index and one grouped query; measured on the seeded size before shipping |

### 13. Open questions (recommended choice first)

| # | Question | Recommendation |
| - | -------- | -------------- |
| 1 | Should an item not carried at a branch show there? | **Hidden** from pickers and lists, a "Not stocked here" switch shows them, and a link opens it read only with a banner |
| 2 | Same switch from the bell for receipts, counts, waste, expenses? | **Yes** for counts, waste and receipts (slice 6). Expenses are not branch stock, so later |
| 3 | What does a transfer notify? | **One "Stock arrived" message** to the receiving branch (`stock.read`), not to the sender; transfers have no sent or rejected steps today |
| 4 | Unticking a branch that holds stock? | **Refuse** until moved or written off |
| 5 | Add a real transfer lifecycle (send, in transit, receive, reject)? | **Not in this release.** It needs a status, an in-transit quantity and a receive screen; plan it separately (Release E, stock) |
| 6 | A product uses an ingredient the branch does not carry. Block the sale or not? | **Never block.** Skip the deduction and warn in the product editor |
| 7 | Branch on notifications: new column or read it from `Data`? | **New column**, with the existing fallback for old rows |
| 8 | Tapping a push when the app is closed (web)? | **Query parameter** `wtfBranch`, checked by the app, never trusted by the server |
| 9 | Who may change "Stocked at"? | **`stock.write` plus a right to each branch changed**, Owner and Admin all; no new permission. Alternative: a new `items.stocked.manage` permission (adds roles work and the SQL grants) |
| 10 | New branch: start with every item stocked or none? | **Every item stocked** (as today), shop unticks later |
| 11 | Release label: the 9 Dec note says Release B, the 12 Dec list (A to E) puts daily ops in B and stock in E | **Confirm.** The plan does not depend on it. Suggest branch awareness in the stock release (E) or with onboarding and white labeling as the coordinator said |
| 12 | A record in a branch the person may not use: what message? | **Same "could not find" message as missing**, no branch name (changes the draft) |
| 13 | A transfer into a branch that does not carry the item? | **Stock it there automatically** after a confirm line, audited |
| 14 | Notification backfill depth | **Unread plus the last 30 days**, rest stays null |
| 15 | Load test with k6 from the laptop on staging? | **Optional**, after slice 7, only for the list and alert endpoints |
