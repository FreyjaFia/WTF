## Kitchen shop day (night shifts and a Served date picker) [Planned]

Added 6 Dec 2026. Pogi asked whether the kitchen board shows only today's orders and whether a date filter would help.
Planning only, no code. Written against `release/offline7-kitchen-branches-tidy`.

### What the board does today (checked in code)

- **New / Preparing / Ready show every open order, with no date limit.** `GetKitchenBoardHandler` takes orders with an open
  kitchen state and order status Pending or Completed. Cancelled or refunded orders that were already started show as red
  "stop making" cards until dismissed.
- **Served view** shows orders served since the start of the shop's local calendar day (`RequestTimeZone.StartOfTodayUtc`,
  Asia/Manila from the shop setting, midnight).
- **Stale orders:** an open order created on an earlier local calendar day (`KitchenBoardRules.IsStale`) goes into the amber
  "N orders from an earlier day still open" box. "Clear old" (`ClearOldKitchenOrdersHandler`) marks them Served at the
  click time and writes an audit entry.
- **Branches:** the board has no branch filter of its own; the global branch query filter on orders applies.

### The problem: a shift that runs past midnight

- At 12:00 AM every open order becomes stale, even though the shift is still running.
- The Served view resets at midnight, so the evening's served orders vanish mid-shift and "Bring back" is lost for them.
- "Clear old" marks stale orders Served, not cancelled, so the Kitchen Speed report counts them served at the clear time and
  prep times look longer than they were.

### Plan

1. **Shop-day start hour (do first).** New Brand / tenant setting "Shop day starts at" (whole hour, default 0 = midnight, so
   day-shift shops see no change; a night shop sets about 5 AM). Both rules use it:
   - `KitchenBoardRules.IsStale`: stale only if created before the start of the current shop day.
   - Served cutoff: served since the start of the current shop day (replace `StartOfTodayUtc` with a shop-day version).
   Put the shop-day arithmetic in `WTF.Calculations` (with `ReportPeriods`), add cases to `calculation-cases.json`, and keep
   the tests in `WTF.Tests`. SQL script for the new column: run on the real DB first, then `tools/dbsync.bat`; prod needs it
   too. Add the setting to the staging seed (a cafe that opens early morning can keep 0; no marker text).
   Report days can adopt the same setting later; out of scope here.
2. **Served date picker (optional, later, only if staff ask).** A date field in the board's filters drawer, defaulting to the
   current shop day, listing orders served in the chosen shop day. Cons to weigh: little use (past orders are in Orders and
   the Kitchen Speed report), one more control on a small tablet, and calendar dates split a night shift unless tied to the
   shop-day hour. Limit "Bring back" to the current shop day so an old order cannot land on the live board by accident.
   Do not put any date filter on New / Preparing / Ready: an open order from yesterday must stay visible.
3. **Clear old (small follow-up, decide with Pogi).** Consider an option to cancel-style clear that does not count toward
   speed averages, or exclude `ClearedAsOld` orders from the Kitchen Speed report.

### Tests and checks

- Calculation cases around the cutoff (order at 11:50 PM with start hour 0 and with 5; served at 4:59 AM and 5:01 AM).
- Playwright at 375 / 820 / 1440 with the browser time zone `Asia/Manila`: an order created before midnight stays on the
  main board when the start hour is 5, and moves to the amber box after the shop day starts.

### Decisions

- Recommended: build step 1 first; add step 2 only on request. Not built yet; awaiting Pogi's go.
