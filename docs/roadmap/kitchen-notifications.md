## Kitchen Notifications (push for the kitchen board) [Built]

Added 30 Nov 2026. Pogi asked: "Kitchen process? No notifs?" This plan adds push notifications to the kitchen flow. Planning
only, no code. Written against the release branch `release/offline7-kitchen-branches` (kitchen board built, not on main).

### What happens today (checked in code)

- **Push exists** (`PushNotificationService`, FCM for web and Android, Huawei Push Kit). Devices register through
  `POST /api/push/subscribe` for any signed-in user (no permission needed). The app routes a tap by the `type` and `path`
  fields in the push data (`push-notification.service.ts`).
- **Does a Kitchen-role user get "New order created"? Yes, by accident, if their device registered a token.**
  `SendToOthersAsync` sends to every active user with a token in the order's branch (or with scope "all branches"), except
  the Admin viewer role and the person who made the order. It does not look at permissions, role or plan. So a Kitchen user
  gets "New order created / Order #12 - PHP 180.00" (a **price**, which the kitchen DTO deliberately never shows), and
  tapping it opens `/orders/editor/{id}`, a page the Kitchen role cannot open (no `orders.read`). The same goes for
  "Order completed / cancelled / refunded" pushes (they open `/orders/details/{id}`) and online-order and chat pushes.
  Whether a kitchen tablet has a token depends on whether the browser or app asked for notification permission on that
  device; nothing in the kitchen flow prompts for it.
- **It also fires in the wrong cases:** the push is sent when the order is created, whether or not the shop uses the board
  (it follows no setting), and a Cashier gets it too. For a shop with the board on, the people who need a ticket alert
  are the kitchen; for a shop with the board off, nobody does.
- **The kitchen board itself sends no push.** `MoveKitchenOrderHandler` (New / Preparing / Ready / Served), the
  CHANGED / ADDED note in `UpdateOrderHandler`, the "stop making" card for a cancelled order and `ClearOldKitchenOrders`
  only send the SignalR "order updated" message to the branch's dashboard group (`KitchenNotify.OrderChangedAsync`). That
  works only while a screen is open and connected. The one exception: Ready on a **customer-link** order runs
  `MarkOrderReadyCommand`, which writes a chat message and tells the customer, not staff.
- **No push is sent to the cashier when an order is Ready.** The cashier only sees it if they look at the board or list.
- The board has a local chime on a new order (planned as "off by default; browsers need a tap first"). It works only on a
  foreground tab, so it does not help a tablet that went to sleep or a phone in a pocket.
- There is no kitchen kind in the in-app notifications inbox (`NotificationKinds`: StockAlert, WasteReview, Subscription,
  HeldOrderReview).

### Goal

The right person is told at the right moment, with nothing the role must not see, on any device that is signed in:

1. **Kitchen** gets one push per new ticket. Changes, additions and stop-making show on the board only (live highlight and sound), so the kitchen is not spammed.
2. **Cashier (and whoever made the order)** hears that the order is Ready.
3. People who must not get these (Admin viewer, Stock manager, other branches, shops without the board) do not.

### Recommendation: a kitchen push family, separate from the order pushes

**Default is two pushes only (Pogi, 30 Nov 2026, to avoid spam): New ticket to the kitchen and Ready to the cashier or creator.** The Changed, Added and Stop-making rows below stay on the board only by default: the card gets its red tag or "Cancelled, stop making" state live and the board chime plays (a louder, different chime for stop-making), but no push is sent. A second shop option, **"Also push ticket changes"** (default **off**, shown under "Send kitchen alerts to devices"), turns those three pushes on for shops that want them; the build keeps the code for them, behind that option. Nothing else in the rows changes.

Add one method per moment to `IPushNotificationService`, next to the existing ones. They all share two rules:

- **Audience by what the user can do, not by role name.** Kitchen pushes go to active users in the order's branch who hold
  `kitchen.update` (kitchen staff and the cashiers who also work the board). "Ready" pushes go to the **order's creator**
  plus other active users in the branch with `orders.read` who are on shift (see question 5). Both read the effective
  permissions the same way the policies do, so a custom role works without a code change.
- **Only when the board is really on.** Every kitchen push first checks `KitchenTracking.IsOnAsync` (plan includes
  `kitchen` and the shop switch "Use kitchen board" is on) **and** that the order has a `KitchenStatus`. A shop with the
  board off gets today's behaviour minus the Kitchen role being pinged (see "Stop the accidental pushes").

| Moment | Trigger (code) | Title and body | Goes to | Tap opens |
| ------ | -------------- | -------------- | ------- | --------- |
| New ticket | order gets `KitchenStatus = New`: POS create, link order accepted, offline order synced, held order approved (`KitchenTracking.Start`) | "Kitchen ticket #12" / "2x Latte (Iced), 1x Croissant" (first 3 lines, then "+2 more") | kitchen staff of the branch (not the person who made it) | `/kitchen` |
| Changed ticket (**board only by default**) | `UpdateOrderHandler` outcome kind CHANGED | "Order #12 changed" / the stored `KitchenChangeNote` ("-1 Mocha, Latte now Iced") | kitchen staff of the branch | `/kitchen` |
| Added to ticket (**board only by default**) | outcome kind ADDED (also when a Served or Ready order returns to New) | "Order #12: items added" / the added lines only | kitchen staff of the branch | `/kitchen` |
| Stop making (**board only by default**) | order cancelled, voided or refunded while Preparing or Ready (the red card) | "Stop making order #12" / "Cancelled by <first name>" | kitchen staff of the branch | `/kitchen` |
| Ready | `MoveKitchenOrderHandler` to Ready (including skipping from New or Preparing) | "Order #12 is ready" / customer first name or order label | the order's creator, and cashiers on the branch | `/orders/details/{id}` for roles with `orders.read`; `/kitchen` otherwise |

Rules for every row:

- **Kitchen payloads carry no prices, payment, phone or address**, same as the kitchen DTO. The body is built from the
  same line text the board shows (`KitchenLineKeys`), so there is one place that decides what the kitchen may see. A test
  asserts the body never contains "PHP" or a phone number pattern.
- **Never to the person who caused it** (the actor), as the order pushes do today.
- **Idempotent:** a forward tap on an order already at that state sends nothing (the handler already returns early).
  Stepping back never sends a "Ready" push.
- **Sent after the save**, in a try/catch, so a push failure never fails a tap or an order (as `DeliverAsync` does now).
- **Tag for collapsing:** the push data carries `tag = kitchen-{orderId}` so a changed ticket replaces the earlier banner
  on the device instead of stacking.
- **New push `type` values** `kitchen-order`, `kitchen-change`, `kitchen-stop`, `order-ready` in `PushTypes`, and the Angular
  `push-notification.service.ts` routes them (and plays the local chime when the app is open and the setting is on).
  The Android channel for the kitchen kinds is set to high importance with the default sound; a distinct sound is later.
- **Not stored in the notifications inbox.** The inbox (bell, unread count, `Notification` rows) is for things someone
  must act on later (stock, waste, subscription). A ticket alert is gone in minutes and would flood it, so these are push
  only (and the board is the record).

### Stop the accidental pushes

`SendToOthersAsync` stays as the base, with two changes so it stops hitting people it should not:

- The **new-order and status-changed pushes (with prices)** skip users who hold `kitchen.read` but **not** `orders.read`
  (the pure Kitchen role). They get their own kitchen push instead, with no price. Cashiers and managers keep the current
  push.
- When the shop's board is on, the cashier's "New order created" push for an order they did not make stays as is (it is
  useful for a second register); only the Kitchen role changes. Nothing else about the existing nine kinds changes.

### Device side: making sure a kitchen tablet can actually receive

- **Token prompt.** Today the permission prompt comes from the general push setup. For the Kitchen role, ask for
  notification permission on the first visit to `/kitchen` (a clear button "Turn on order alerts", since browsers need a
  tap) and show a small status line on the board ("Alerts on" / "Alerts off: tap to turn on") in the existing board
  header, using the shared alert component. Without this, a kitchen tablet quietly never gets pushes.
- **Sleeping tablet.** The board already offers "keep screen awake". Pushes cover the case where it still slept. Say so in
  the help text.
- **Android app** (Capacitor, `com.wtf.pos`) is the dependable path for a dedicated tablet: it gets FCM (or Huawei) with
  the app closed. A web tab only gets pushes while the browser allows it; the plan documents this, no extra work.
- **One person, many devices:** tokens are per device (existing), so the tablet and a phone both ring. A per-user "mute
  kitchen alerts" switch lives in the profile menu (default on for Kitchen role, off-able; see question 6).

### Settings and gating

- No new plan key: it rides on `kitchen` (Pro and Business) and the shop switch "Use kitchen board".
- One new per-shop option under the existing switch (Brand page): **"Send kitchen alerts to devices"** (default **on** when
  the board is on). Off gives today's board-only behaviour. Column on `TenantSettings`, same script style as
  `KitchenBoardEnabled`.
- Per-user mute: see "Every notification is permission-based" (per group, stored per user).
- Branch scope: `SendToOthersAsync` already limits to the order's branch or users who see all branches. Kitchen pushes
  reuse that exact filter, so a Main kitchen never hears a Branch-2 order, and an "All branches" owner hears every branch
  (they can mute).

### Data and code touched (build step list)

1. **Plan-first decisions** (this file's table) confirmed by Pogi.
2. SQL script `tools/sql/<next date>_add_kitchen_alert_settings.sql`: `TenantSettings.KitchenAlertsEnabled` (bit, default 1),
   the per-user mute column. Idempotent; run on the real `WTF` DB first, then `tools/dbsync.bat` (scaffold kept as
   generated; say which DB). Check `tools/sql` for the next free date on the release branch before naming it.
3. `WTF.Api/Services/PushNotificationService.cs`: five new methods, an audience query built on effective permissions, the
   two filters in "Stop the accidental pushes". `KitchenAlertText` (small static class next to `KitchenLineKeys`) builds
   the bodies. Body arithmetic or line summaries that are business rules go to `WTF.Calculations/Kitchen`
   (for example "first three lines then +N more"), with tests in `WTF.Tests`.
4. Call sites: `KitchenTracking.Start` callers (`CreateOrderHandler`, the link accept, offline sync, held approval),
   `UpdateOrderHandler` kitchen diff block, `VoidOrderHandler` and the status paths (stop making), `MoveKitchenOrderHandler.ApplyAsync`
   (Ready). Each after save, behind one helper `KitchenAlerts.SendAsync(...)` that checks board on and shop option.
5. Angular: `push-notification.service.ts` (new types, chime when foreground, tag handling), kitchen board header alert
   status and "Turn on order alerts" button, profile menu mute switch. Shared alert component, existing POS classes,
   200 ms ease-out animations.
6. Tests: .NET unit tests for audience (kitchen vs cashier vs viewer, other branch, actor excluded, board off, option off,
   no price in body), DB test for the permission query; Angular specs for routing of the new types. Playwright is limited
   because real push cannot run in headless browsers: the E2E fakes `IFcmPushClient` (the test server registers a recording
   client and exposes it through a test-only endpoint), then checks at 375 / 820 / 1440 that the board header shows the
   alert state and the mute switch fits, using the throwaway DB, at least 3 workers, own tag, ports and stop file.
7. **Staging seed (`src/WTF.StagingSeed`):** nothing new is stored in tables except the two settings, so seed the shop with
   alerts on and the kitchen user (already seeded) with the mute off. Orders already in New / Preparing / Ready exist for
   the demo; add one Ready order created by the cashier so "Ready" has a visible target. Real FCM does not run on staging
   without keys, so the demo shows the board header "Alerts on" state; say so to Pogi when handing over.
8. Docs: update `kitchen-orders-view.md` ("Not built / later" gets a pointer here) and the status row in `docs/ROADMAP.md`.

### Edge cases

- **Offline register sale:** the kitchen hears about it when it syncs (the same moment the card appears), with the
  existing "Offline: tell the kitchen" reminder still shown at the register.
- **Many orders at once** (sync of a backlog): collapse to one push "5 new orders" when more than three tickets start for
  the same branch within 10 seconds (constant first; the rule lives in `WTF.Calculations/Kitchen`).
- **Order edited right after creating:** the New push and the CHANGED push are separate; the shared `tag` replaces the
  first banner so the kitchen sees one up-to-date line.
- **Ready tapped by the cashier** sends nothing to the cashier (they are the actor); the kitchen is not told (they already
  know). Ready tapped by the kitchen reaches the order's creator; the branch filter still applies, so a creator who does not work in that branch is skipped.
- **Kitchen user with no token / permission denied:** nothing fails; the board header shows "Alerts off".
- **Customer-link Ready:** keeps the existing customer chat message and notification; the staff "Ready" push goes to the
  cashier as above.
- **Role change or plan downgrade:** the audience is computed at send time from effective permissions, so a downgraded plan
  or a removed permission stops pushes with no cleanup.
- **Privacy:** customer name shows as first name or the order label only; never phone or address.

### Risks

- Push needs real FCM / Huawei credentials per environment; unconfigured environments skip silently (existing behaviour,
  logged). Pilot production keys must be checked before promising Pogi that tablets ring.
- A web tab on iOS Safari needs the app added to the home screen to get web push; the Android app is the dependable
  kitchen device. State this in the help text rather than promise web push everywhere.
- Over-notifying: three kitchen staff each getting every ticket. Mitigated by the grouping rule, the shared tag and the mute.
- The audience query joins roles and permissions per send; it runs once per event (not per token) and uses indexes that
  exist. Measure on the staging seed before the build is called done.

### Every notification is permission-based (added 30 Nov 2026, Pogi's request)

Pogi asked that notifications follow permissions, not "everyone with a device in the branch". This applies to **all** push
kinds, not only the kitchen ones. Today (checked in code): order pushes (`SendToOthersAsync`) pick by branch and a
hard-coded "not Admin viewer" rule; stock, waste review and held-order review already pick by **role lists** built from the
catalog (`SystemRolePermissions.RolesWith("stock.read")`, `RolesWith("orders.override")`, and `stock.waste.review` for waste),
which ignore custom roles and per-user overrides; subscription goes to billing owners. The order pushes are the outlier.

**One rule, one place.** A new `NotificationAudience` class in `Features/Notifications` answers "who is told about this
kind, for this branch". Every kind calls it and nothing builds its own recipient query. It returns active users who:

1. hold the kind's permission key, resolved the same way the API policies resolve it (system role, custom role, per-user
   overrides, and the shop's plan features, so a downgraded plan or a removed permission stops pushes with no cleanup);
2. work in the subject's branch (scope "all branches" or listed in `UserBranches`), for kinds that belong to a branch;
3. are not the actor (the person who caused it), and have not muted that group (below).

| Kind | Permission needed | Branch? | Price in text? |
| ---- | ----------------- | ------- | -------------- |
| New order created (POS or offline sync) | `orders.write` | yes | only if the user also holds `orders.read` (always true with `orders.write`); otherwise the no-price text |
| New online (customer link) order | `orders.write` (the people who can accept it) | yes | same |
| Order status changed (completed, cancelled, refunded, overridden) | `orders.write` | yes | same |
| Order chat message from a customer | `chat.write` (people who can reply; replaces "never viewers") | yes | no money in chat previews |
| Kitchen: new ticket (and, only if the shop opts in, changed, added, stop-making) | `kitchen.update` | yes | never a price |
| Kitchen: order Ready | `orders.write` | yes | no price (order label only) |
| Low stock / stock reminder | `stock.read`; the per-item recipients list keeps narrowing it | yes (per branch stock) | no cost (needs `inventory.costs.read`, which pushes never use) |
| Waste to review | `stock.waste.review` | yes | no cost |
| Held offline orders to review | `orders.override` | yes | amount only if the user holds `orders.read` |
| Subscription / billing | `subscription.billing` | no (shop-wide) | n/a |

- **Price rule, stated once.** A push text may contain an amount only for a user who holds `orders.read`. The audience class
  returns two groups (with and without price), and the sender builds the matching text for each group. The pure Kitchen role
  therefore never receives "PHP 180.00" (this replaces the "skip Kitchen role" patch in "Stop the accidental pushes"; that
  section now just means: the order pushes move onto `NotificationAudience` and the hard-coded Admin viewer check is
  deleted, because viewers do not hold `orders.write` and are excluded by the rule itself).
- **No new permission keys needed.** Existing keys already say who acts on each thing, so an owner changes who rings by
  changing roles on the existing Roles page. If Pogi later wants "can see alerts" separate from "can do the work", add
  `notifications.*` keys then (see question 15).
- **Per-user mute** grows from kitchen-only to **groups**: Orders, Chat, Kitchen, Stock and waste. Stored per user (one
  small table `UserNotificationMutes(UserId, Group)`, or a bitmask column on `Users` if a user-settings row does not exist
  by build time; check first). Subscription and held-order review **cannot** be muted (money and approvals). Muting only
  stops the device push; the bell inbox rows for stock, waste, subscription and review still save as today.
- **Same on the app side.** The profile menu gets one "Alerts" page listing only the groups the user's permissions give
  them (a cashier never sees "Stock"), each with a switch, plus the device permission status ("Alerts on / off: tap to turn
  on"). Shared components, POS classes, filters not needed; tested at 375 / 820 / 1440.
- **Registering a device stays open to any signed-in user** (a token is harmless without a matching audience).
- **Tests.** One audience test per kind in `WTF.Tests`: has the key (told), lacks it (not told), custom role with the key
  (told), per-user override removes it (not told), other branch (not told), all-branches user (told), actor (not told),
  muted (not told except the two unmutable kinds), board off or plan without `kitchen` (no kitchen kinds), and the
  price-free text for a user without `orders.read`.
- **Staging seed.** The seeded roles already differ (admin, manager, cashier, viewer, stockmgr, itemmgr, kitchen). Check
  that each shows the expected alert groups on the Alerts page; no new seed data beyond one muted-group example for the
  manager.
- **Rollout risk.** Behaviour changes for people who got pushes by accident (viewer-like or kitchen roles, and everyone
  with a custom role lacking the key). That is the intent; say it in the release notes. Existing stock recipient choices stay.

### Decisions (open, with recommendations)

Pogi said yes to planning this; nothing below is built yet. The thread chose the recommendation for each (Pogi's rule:
recommendations stand unless he says otherwise).

| # | Question | Chose |
| - | -------- | ----- |
| 1 | Should a new ticket push the kitchen automatically? | Yes, only when the board is on and the shop option is on |
| 2 | Should kitchen pushes show prices like today's "New order created"? | No. Kitchen pushes show lines only; the pure Kitchen role stops getting the price push |
| 3 | Who is told when an order is Ready? | The order's creator plus cashiers in the branch (not the person who tapped) |
| 4 | Should changed, added and stop-making alerts also push? | **Changed 30 Nov 2026 (Pogi: it would spam).** Two pushes by default: new ticket and Ready. The other three are board only (highlight and sound), with optional pushes behind a shop setting, off by default |
| 5 | Notify cashiers who are not on shift? | There is no shift model; send to users with a registered active token in the branch (a signed-out device has its token deactivated) |
| 6 | Per-user mute? | Yes, a switch in the profile menu, default on for Kitchen role |
| 7 | Keep alerts in the bell inbox? | No, push only (a ticket is gone in minutes) |
| 8 | Add a shop option to turn kitchen alerts off? | Yes, default on when the board is on |
| 9 | Grouping many orders at once? | Yes, one "N new orders" push when more than three start within 10 seconds |
| 19 | Which kitchen moments push by default? | New ticket and Ready only. Changed, added and stop-making are board only (live highlight and chime), with the optional "Also push ticket changes" shop setting, default off |
| 10 | Distinct kitchen sound? | Not in version one; high-importance channel with the default sound |
| 11 | Customer-facing "Preparing" push? | No (kitchen plan decision 12 stays) |
| 12 | Which device is the supported kitchen device? | The Android app on a tablet; web push works where the browser allows it |
| 13 | Should every notification (orders, online orders, chat, status, stock, waste, held-order review, subscription) be permission-based per branch, not "all branch staff"? | Yes. One `NotificationAudience` class resolves permission, branch, actor and mute for every kind |
| 14 | Which permission rings for order pushes? | `orders.write` (people who act on orders), `chat.write` for chat, `kitchen.update` for kitchen, `stock.read` and `stock.waste.review` for stock and waste, `orders.override` for held-order review, `subscription.billing` for billing. No new keys |
| 15 | Add separate `notifications.*` keys so "sees alerts" differs from "does the work"? | Not now. Existing keys already match who needs each alert; add later only if an owner needs the split |
| 16 | Prices in push text? | Only for users holding `orders.read`; everyone else gets a no-price text. Never costs |
| 17 | Mute: kitchen only, or per group? | Per group (Orders, Chat, Kitchen, Stock and waste); subscription and held-order review cannot be muted |
| 18 | Should the hard-coded "not Admin viewer" rule stay? | No, delete it; viewers lack `orders.write` so the rule covers them |

### Build phases

1. **Backend:** `NotificationAudience` first (all kinds move onto it, with the per-kind tests), then script, settings, `KitchenAlerts` helper, audience query, five pushes, stop the price push for the Kitchen
   role, tests. Fakes for the push clients.
2. **App:** new push types routing, foreground chime, board header alert status and permission button, profile mute.
3. **Staging and docs:** seed tweaks, roadmap rows, the E2E at three widths.
4. **Later:** distinct sound, per-station alerts (when stations exist), a "late ticket" push when a card stays New for
   more than 10 minutes (reuse the age constants), a daily "unserved from yesterday" push to the manager.

### As built (30 Nov 2026)

SQL script `tools/sql/20270104_add_notification_audience.sql` must be run on the real WTF database first, then `tools/dbsync.bat`
(the entity files were written by hand in scaffold style, not scaffolded).

Choices made while building, each the recommended option:

- The kitchen ticket push replaces the "New order created" price push for people holding `kitchen.update`, so nobody gets both.
- Stock alerts keep `stock.write` as the default audience (chosen recipients are narrowed by `stock.read`).
- Ready goes to `orders.write` holders of the branch except the person who moved it, and opens `/orders/details/{id}`.
- More than 3 tickets in 10 seconds in one branch send one "N new orders" push (tag `kitchen-batch-{branch}`).
- Ready is sent only when an order moves into Ready from below, not for Served or a step back.
- Muting stops device pushes only; bell rows are still saved. Subscription and offline-orders groups cannot be muted.
- No new kitchen kinds in the bell inbox.
- A persistent inline banner shows the device state (the shared alert component auto-dismisses).

### Bell rows for every push (added 30 Nov 2026)

Pogi asked that what is pushed is also in the bell, and that tapping the push reads the same row (as Facebook does).

- Every order and kitchen push now also saves one bell row per person who should hear it (kinds `OrderCreated`, `OnlineOrder`,
  `OrderStatus`, `OrderReady`, `OrderMessage`, `KitchenTicket`, `KitchenChange`, `KitchenStop`). Rows are saved even where no push
  provider is set up. A muted group keeps its rows and only loses the device push. A rush still shows one row per ticket.
- The kitchen ticket row has the lines and no price. People holding `kitchen.update` get the ticket row, not the price row (no double).
- Opening a page reads the rows whose path is that page (`POST /api/notifications/read` with `path`, query ignored), however the
  person got there: push tap, bell, menu. A new row for the page already open (a ticket on the kitchen board) is read at once.
- Order rows older than 14 days are deleted when a new one is saved for the same person.
- Staging seed adds bell rows for the new kitchen tickets and the ready order.

### Where each bell row and push opens (checked 8 Dec 2026)

- Chat message: `/orders/editor/{id}?chat=open` for an accepted unpaid order, `/orders/details/{id}?chat=open` for every other order. The bell row now carries `?chat=open` too, so the chat opens from the bell, not only from the push.
- New order (no board): editor while unpaid, details once paid. Order status, ready: details. Online order: `/orders/list`. Kitchen ticket, change, stop: `/kitchen`.
- Staging seed: chat and online-order rows now belong to real customer-link orders that have a conversation (the chat panel only exists for those, and answered "Order not found" for the old walk-in rows). Two rows per kind.
- Covered by `wtf-e2e/tests/notifications/bell-links.spec.ts` at 375, 820 and 1440.
