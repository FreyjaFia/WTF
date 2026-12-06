## Kitchen Speed report [Built]

Built 6 Dec 2026 on the release branch `release/offline7-kitchen-branches`. Pogi asked for a report on how fast the kitchen is.

### What it shows

Reports > Operations > **Kitchen Speed**. Counts orders the kitchen marked Ready (cancelled orders and orders still waiting
for approval are left out). Each row is a group of orders with:

- **Wait**: order taken to Preparing. **Making**: Preparing to Ready. **Pickup**: Ready to Served. **Order to Ready**: the
  whole wait the customer feels. A step with a missing time is left out of its own average, never counted as zero.
- **Over Target**: the share of orders whose Order to Ready was slower than the shop's target (strictly slower).
- Group By: **Day** (the shop's local day), **Hour of day** (local hour, only hours with orders), **Slowest orders** (the 50
  slowest, with the order number, branch code when the shop has several branches, and when it was taken).
- Filters: date range, order source (shop or customer link), and the branch switcher (the report follows the branch the
  person works in; All branches adds the branch code to the order labels). Summary tiles, search, sort, CSV, Excel and PDF
  work like the other reports.

### Rules

- All arithmetic is in `WTF.Calculations/Kitchen/KitchenSpeedRules.cs` (built on `ReportRules.MinutesBetween` and
  `AverageMinutes`). Tiles on the screen combine rows with `combineAverages` (weighted by each row's known count) in
  `shared/calculations/kitchen-speed.ts`; both sides run the cases `kitchenCombine` and `kitchenOverTarget` in
  `calculation-cases.json`.
- Target time: `TenantSettings.KitchenTargetMinutes`, default 10, allowed 1 to 120, set on the Brand page under Kitchen
  (only shown while the kitchen board is on). Counted from when the order was taken, not from Preparing.
- Gate: `reports.read` plus the plan feature `kitchen` (and the shop's "Use kitchen board" switch, which already removes
  the feature). Without it the endpoint answers `not_in_plan` and the catalog hides the card.
- Not tracked: per item timing, per person timing, a "late" colour on the board.

### SQL

`tools/sql/20270105_add_kitchen_target_minutes.sql` (run after 20270104; safe to run twice). Run it on the real database
(`.\SQLEXPRESS`) before deploying the API, then `tools\dbsync.bat`. The entity and DbContext lines were added by hand to
match what the scaffold writes; the next real dbsync on the laptop replaces them.

### Staging demo data

The staging seed adds 14 days of finished kitchen orders (about 140, morning rush and lunch peak slower, BGC slowest,
Quezon City quickest) so the report is full on demo day.
