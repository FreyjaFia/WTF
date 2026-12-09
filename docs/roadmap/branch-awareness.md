## Branch awareness: items, purchase orders, stock transfers [Proposed, 9 Dec 2026, decisions open]

Its own release ("Release B"), kept apart from the security work in Release A. Added at Pogi's request after the bell opened an order from another branch and showed "Order not found" (fixed for orders on the hotfix branch).

No dependency on Release A; it can ship on its own. Refined 9 Dec 2026 against the code.

### What exists today

- `PurchaseOrders.BranchId` and `StockTransfers.FromBranchId / ToBranchId` are already in the data, so **no new column is needed** for purchase orders and transfers; only the API reads and the bell need work.
- Every item has an `ItemBranchStocks` row in every branch of its shop (zero where it holds nothing; `StockBranchRows`), so a branch list cannot be "has a row". It needs an explicit flag.
- Stock alerts are already per item and branch, and the text already names the branch (`StockBranchLabel`, only when the shop runs more than one branch). What is missing is the bell opening the right branch.
- **Built in v1.24.0 (orders only):** `BranchService.switchForRecord`, `RecordNavigationService.open(path, branchId)` (the bell, the Notifications page and push taps all use it), order lookups across allowed branches, and bell rows that name the order's branch. The row's branch is not stored: `BranchesOfOrdersAsync` reads it from the order at list time, and pushes carry `branchId`.
- **Still missing:** rows about anything that is not an order (stock alerts, purchase orders, transfers) have no branch, because there is no order to read it from and `Notifications` has no branch column. The stock alert row's subject is an item and branch pair, so it cannot be derived either.

### Design

1. **Items "Stocked at".** Add `ItemBranchStocks.IsStocked bit NOT NULL DEFAULT 1` (one script, idempotent, every existing row stays stocked, so nothing changes at deploy). The item editor gets a "Stocked at" multi-select under the stock section, same control and wording as the product "Sold at" selector (shared component, default "All branches"). Unticking a branch is refused while that branch still holds stock (the message says to transfer or write it off first, the same check the branch close checklist already uses). A branch that is not stocked is skipped by: stock alerts (`StockAlertService.EvaluateAsync` returns early), the reorder list, the receive/count/waste item pickers, and the branch's stock list (shown under a "Not stocked here" filter option instead). Transfers may still target it, which turns `IsStocked` on, with a confirmation line. New items default to all branches. New branches: items stay stocked everywhere unless the shop picks otherwise (matches today).
2. **Notifications carry the branch.** Add `Notifications.BranchId uniqueidentifier NULL` (same script family) set from the item stock row, purchase order or transfer the message is about, and returned as `branchId` in `NotificationDto` (push payload too). The list handler keeps deriving the branch for order rows and uses the stored one first for the rest, always checked against the branches the person may use. Old rows stay null and keep today's behaviour. Alert text for these kinds moves into a `WTF.Calculations` rules class like `OrderAlertRules`, shared by push, bell row and seed. Transfers use the **receiving** branch for "arrived" and the **sending** branch for "sent" (Question 3).
3. **Bell switches branch: already built.** Nothing new to build in the app for the switch itself; the new rows only have to carry `branchId` (the DTO and `RecordNavigationService` already use it). Pages opened by a pasted link call `switchForRecord` after they load, as the order pages do.
4. **By-id lookups.** `GET purchase orders/{id}` and `GET stock transfers/{id}` find the record in any branch the person can use (the pattern `GetOrderByIdHandler` got), return `branchId` and `branchCode`, and the pages call `switchForRecord` after load, so a pasted link works too, not only the bell. Lists keep following the branch switcher.
5. **Not changed:** products, categories, add-ons, customers, suppliers, promotions and users stay shop-wide.

### Offline, tenant, plan

Offline: the switch is skipped offline (rule 3) and the stocked-at list is part of the item data the POS already caches; alerts and by-id lookups need the server anyway. Tenant: `IsStocked` rides on the already tenant-filtered row; the notification branch is checked against the person's allowed branches on read. Plan: no new plan key; "Stocked at" shows only when the shop has more than one branch, like the branch switcher.

### Tests and seed

.NET: alert skipped for a non-stocked branch and sent for a stocked one; unticking refused while stock remains; notification carries the branch for each kind; by-id lookups across branches (allowed and not allowed); script idempotent. Angular: item editor selector specs, bell spec (switch, no switch on All, not allowed, offline), purchase order and transfer page specs. Playwright: from branch A open a purchase order, transfer and stock alert of branch B via the bell at 375/820/1440 and see the branch change; an item not stocked at a branch has no alert there.
Staging seed: a couple of items not stocked at the smaller branches (for example a cold-brew keg only at the main branch), a purchase order and a pending transfer in each branch, and one unread stock alert and one transfer notification in a branch other than the default so the bell switch shows on demo.

### Open questions

| # | Question | Recommendation |
| - | -------- | -------------- |
| 1 | Should a non-stocked item show on branches that do not carry it? | **Hidden** from pickers and lists, with a "Not stocked here" filter and a note when opened by link. |
| 2 | Do receipts, counts, waste and expenses need the same switch from the bell? | **Yes**, same `switchForRecord` call, after purchase orders and transfers. |
| 3 | Which branch does a transfer notification open? | **Receiving branch** for "arrived", **sending branch** for "sent" or "rejected". |
| 4 | Should unticking a branch with stock be allowed? | **No**, require stock to be moved or written off first. |
