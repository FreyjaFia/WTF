# Manager approval for cancels and refunds (Release A, slice A2)

Status: built on branch `release/release-a` (9 Dec 2026), not merged. Plan: `plans/release-a/release-a-security.md`, section A2.

## What it does

- A shop setting (Management > Shop) says when a cancel or refund needs a manager: **Off** (default, today's behaviour), **Refunds**, or **Refunds and cancels**. A second setting says how long a request waits (default 12 hours).
- Two permissions: `orders.void.direct` (cancel or refund without asking: Owner and Admin) and `orders.void.approve` (approve other people's requests and type a manager password on the spot: Owner and Admin). Custom roles that hold `orders.override` get both from the SQL script, once, with an audit row per shop.
- A person who needs approval has two ways:
  - **Manager is here:** the manager types their username and password in the refund dialog. The server checks it with the same lock as the sign-in (five wrong passwords lock the manager's name), checks they are active, in the same shop, may approve and can work in the order's branch. The password is never stored or logged. Any failure answers with the same generic message.
  - **Ask a manager:** `POST /api/orders/{id}/void-requests`. Approvers of the order's branch get a push and a bell row (always-on group "Void approvals"). They approve or reject (a short note is required to reject) from Orders > Needs attention > Void requests. Approving runs the cancel or refund on the server right then through `OrderVoider`, so the cashier's device does not have to be online.
- Requests go stale when the order changed after they were made, and expire after the shop's expiry (written lazily when seen). Nobody approves their own request. The asker or any approver can cancel an open request. One open request per order.
- The refund record (`OrderRefunds`) keeps who asked, who approved, when, and the mode (0 none needed, 1 direct permission, 2 on the spot, 3 request). The `OrderVoided` audit entry carries the same.
- Audit actions: `OrderVoidRequested`, `OrderVoidApproved`, `OrderVoidRejected`, `OrderVoidRequestCancelled`, `ManagerApprovalFailed` (entity `VoidRequest`).

## API

`PATCH /api/orders/{id}/void` accepts `approval: { username, password }`; approval needed and missing answers 403 `{ code: "approval_required" }`, bad credentials 400 `{ code: "approval_invalid" }`, a locked manager 429 `{ code: "locked", retryAfterSeconds }`. Request routes: `POST /api/orders/{id}/void-requests`, `GET /api/orders/void-requests`, `GET .../{id}`, `GET .../count`, `POST .../{id}/approve|reject|cancel`. `OrderDto.openVoidRequest` carries the waiting request. The catalog sync and the shop settings carry `voidApprovalMode` and `voidRequestExpiryMinutes`.

## Rules in code

`WTF.Calculations/Orders/VoidApprovalRules` (who needs approval, expiry, stale check) and `VoidAlertRules` (push, bell row and seed share the wording), both tested in `WTF.Tests`.

## SQL

`tools/sql/20270108_add_void_approval.sql`: `VoidRequests` table, `TenantSettings.VoidApprovalMode` and `VoidRequestExpiryMinutes`, the `OrderRefunds.VoidRequestId` foreign key, the role grants. Idempotent. Run on `.\SQLEXPRESS`, then `tools\dbsync.bat`.

## Staging seed

Mode set to Refunds, one request waiting (Joy asked, BGC branch), one not approved (Quezon City), two refunds a manager approved (on the spot and by request), and the matching bell rows.
