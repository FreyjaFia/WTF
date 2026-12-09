# Refunds with reasons (Release A, slice A3)

Status: built on branch `release-a3-refund-reasons` (9 Dec 2026), not merged. Plan: `plans/release-a/release-a-security.md`, section A3.

## What it does

- Cancelling an open order or refunding a completed one now asks for a **reason** from a shop-managed list, plus an optional note (required for reasons marked "Note required", like Other).
- Every cancel or refund writes one `OrderRefunds` row (kind, reason, note, who, when, amount given back, tips given back, payment method, lines not returned) in the same transaction as the void, and the audit entry carries the reason.
- The reasons list lives at Management > Setup > Refund Reasons (`/management/setup/refund-reasons`): add, edit, turn off, restore, sort order, applies to cancels, refunds or both.
- The voided orders report shows the reason and who approved, has a Reason filter and a by-reason strip.
- The POS catalog sync carries the reasons so the dialog works offline for choosing; the refund itself is online only (no offline queue).

## Decisions (coordinator recommendations used)

- Whole-order refunds only (no partial refunds yet).
- Tips are given back with the refund and stored in `TipsAmount`.
- No plan gating.
- "Other" is the only system reason: it needs a note and cannot be turned off.
- `Orders.Note` = the note, or the reason name when no note is written.
- Deactivate and restore are POST, like waste reasons.
- Backfill creates a row for old voided orders but skips rejected orders (they carry a RejectionReason, not a refund).
- New shops get the 7 default reasons from the new-shop template (`RefundRules.DefaultReasons`).
- Permissions: `refundreasons.read` (Admin, Admin Viewer, Cashier) and `refundreasons.manage` (Admin). Custom roles with `orders.write` get read, custom roles with `wastereasons.manage` get manage (one-time copy in the script).
- `OrderVoider` is a separate service so slice A2 (void approval) can reuse it.

## Where the code is

- SQL: `tools/sql/20270107_add_refund_reasons_and_order_refunds.sql` (idempotent, includes backfill and defaults).
- Rules: `WTF.Calculations/Orders/RefundRules.cs` (`RefundReportRules` for report totals).
- API: `Features/Refunds/`, `Features/Orders/OrderVoider.cs`, `VoidOrderHandler`, void report handlers.
- POS: `shared/components/refund-order-dialog`, `features/management/refund-reasons`.
- Staging seed: 7 refunds and 3 cancels with reasons.

## Laptop steps

1. Run the 20270107 script on `.\SQLEXPRESS`, then `tools\dbsync.bat` (after A1's 20270106). Keep the scaffold as generated.
2. The hand-written `RefundReason.cs`, `OrderRefund.cs` and their `WTFDbContext` configuration will be replaced by the scaffold and gain inverse navigations; build and fix only true duplicates.
3. Check `permission-catalog.json` still matches `PermissionCatalog.cs`.
