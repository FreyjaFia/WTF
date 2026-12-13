# WTF POS - Feature Roadmap

This is the index. Each feature's full design, decisions and status live in its own file under `docs/roadmap/`.
Open only the file for the feature you are working on; do not load them all. When a feature's status or design changes,
update its file and the status in the table below.

| Feature | Status | File |
| ------- | ------ | ---- |
| Offline (phases 1-7) | Phases 1-6 completed, 7 built on branch offline-phase-7 (judge at sale time, stock, limits; kitchen hook left for the kitchen build) | [offline](roadmap/offline.md) |
| Inventory (phases 1-9, notifications, polish pass) | Phases 1-5, 7 (slices 1-2) and 9 built; 6 slices 1-3 and 5 built; 8 built on branch `inventory-phase-8`, not merged (suppliers, receiving, par levels and reorder list, purchase orders; expiry, returns, barcode scanning and units still to plan); polish pass: screens checked on 10 Nov 2026, Android and live-shop steps open | [inventory](roadmap/inventory.md) (overview, polish pass; phases in [1](roadmap/inventory-phase1-stock.md), [2-4](roadmap/inventory-phases2-4-alerts-notifications.md), [5-9](roadmap/inventory-phases5-9-costing-profit.md)) |
| Drink Recipe Guide | Nice to have, planned | [drink-recipe-guide](roadmap/drink-recipe-guide.md) |
| Auto-Update | Completed | [auto-update](roadmap/auto-update.md) |
| Audit Log | Completed | [audit-log](roadmap/audit-log.md) |
| Login Rate Limit and Lockout (Release A, slice A1) | Built on branch `release-a1-login-lockout`, not merged; needs `20270106` script and dbsync | [login-lockout](roadmap/login-lockout.md) |
| Sales Reporting (phases 1-4) | Implemented, checked | [sales-reporting](roadmap/sales-reporting.md) |
| Multiple Branches, Branding, Multi-tenant | Planned, design decided | [multiple-branches-and-tenants](roadmap/multiple-branches-and-tenants.md) |
| Multiple Branches per shop | Built on branch `multiple-branches`, not merged: foundation, orders carry the branch, management, switcher, plan cap, staging demo (stock by branch with transfers, Daily Close by branch and the order-number prefix built 20 Nov 2026; kitchen hub groups, branch levels and cost built 21 Nov 2026; price per branch built 21 Nov 2026; products per branch ("Sold at", branch-only products, `products.write.branch`) built 21 Nov 2026; VAT/TIN per branch left out until the accountant confirms) | [multiple-branches](roadmap/multiple-branches.md) |
| Role-Based Access Control | In progress (phases 1 to 5 built on branches, not merged) | [role-based-access](roadmap/role-based-access.md) |
| Block features by subscription plan | Planned, plan written, decisions open | [block-features-by-plan](roadmap/block-features-by-plan.md) |
| Graceful plan-gating failures | Built on branch `graceful-plan-gating-plan` (not merged); Playwright spec to do | [graceful-plan-gating](roadmap/graceful-plan-gating.md) |
| Senior Citizen / PWD discount | Built (phases 1-6 of the plan), accountant to confirm the rules | [senior-pwd-discount](roadmap/senior-pwd-discount.md) |
| Cashless Payments | Planned, needs research | [cashless-payments](roadmap/cashless-payments.md) |
| Receipt and Kitchen Printing | Planned | [receipt-and-kitchen-printing](roadmap/receipt-and-kitchen-printing.md) |
| Kitchen Orders View (kitchen board) | Built on branch `claude/project-thread-gugale`, not merged | [kitchen-orders-view](roadmap/kitchen-orders-view.md) |
| Kitchen Notifications (push for the kitchen) | Built (30 Nov 2026), on the release branch | [kitchen-notifications](roadmap/kitchen-notifications.md) |
| Kitchen Speed report | Built (6 Dec 2026), on the release branch | [kitchen-speed-report](roadmap/kitchen-speed-report.md) |
| Refunds with reasons (Release A, slice A3) | Built on branch `release-a3-refund-reasons` (9 Dec 2026), not merged | [refund-reasons](roadmap/refund-reasons.md) |
| Branch awareness (Release B: stocked-at, branch on purchase orders and transfers, branch notifications) | Built on branch `release-b-branch-awareness` (13 Dec 2026), not merged; needs `20270109` and `20270110` scripts and dbsync | [branch-awareness](roadmap/branch-awareness.md) |
| Manager approval for voids (Release A, slice A2) | Built on branch `release/release-a` (9 Dec 2026), not merged; needs `20270108` script and dbsync | [void-approval](roadmap/void-approval.md) |
| White-labeling and Branding (logo, colors, icon, login, exports) | Phases 2-3 built on branch `release-b-whitelabel` (13 Dec 2026), not merged, not deployed; needs `20270111` script and dbsync; rest planned | [whitelabeling](roadmap/whitelabeling.md) |
| Temperature (Hot / Iced) add-on type | First cut built on branch `temperature-addon` (not merged) | [temperature-addon](roadmap/temperature-addon.md) |
| Setup lists (units and similar) | Setup page built; units and other lists planned | [setup-lists](roadmap/setup-lists.md) |
| Dynamic Catalog Management | Built 6 Nov 2026; browser run and production check to do | [dynamic-catalog](roadmap/dynamic-catalog.md) |
| Promotions / Bundles | Phase 1 completed; ideas for later | [promotions](roadmap/promotions.md) |
| List paging (infinite scroll for Orders, pagination elsewhere) | Built on branch `list-paging`, not merged | [list-paging](roadmap/list-paging.md) |
| Automated Testing Plan | Mostly completed | [automated-testing](roadmap/automated-testing.md) |
| Faster Test Runs (.NET, Angular, Playwright) | Planned, plan written from CI timings (8 Dec 2026); nothing built | [test-runtime](roadmap/test-runtime.md) |
| Customer Ordering Links | Completed | [customer-ordering-links](roadmap/customer-ordering-links.md) (design; [build history](roadmap/customer-ordering-links-build-history.md)) |
| Button States and Text Audit | Partly done | [button-audit](roadmap/button-audit.md) |
| Completed Order Override | Implemented | [order-override](roadmap/order-override.md) |
| Image Storage CORS | Completed | [image-storage-cors](roadmap/image-storage-cors.md) |
| Stale Image Cleanup | Completed | [stale-image-cleanup](roadmap/stale-image-cleanup.md) |
| Chat Images and Message Expiry | Completed | [chat-images-and-expiry](roadmap/chat-images-and-expiry.md) |
| Pilot and shop onboarding (Release B) | Built on branch release-b-onboarding 13 Dec 2026 (invite link, starter menu, first-run wizard, platform onboarding view); not deployed, O5 later | [onboarding](roadmap/onboarding.md) |

Keywords to find the right file: stock, waste, costing, recipes, counts, variance, profit, expenses, notifications, bell,
roles, permissions -> role-based-access; not-in-plan redirect, discard dialog, server logs -> graceful-plan-gating; branches -> inventory or multiple-branches-and-tenants; promotions, coupons, bundles -> promotions; offline sync, review
-> offline; reports, dashboard -> sales-reporting; customer link, chat -> customer-ordering-links, chat-images-and-expiry;
add-on types, categories -> dynamic-catalog; browser or unit tests -> automated-testing.
