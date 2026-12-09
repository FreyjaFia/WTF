## Branch awareness: items, purchase orders, stock transfers [Proposed, 9 Dec 2026, decisions open]

Its own release ("Release B"), kept apart from the security work in Release A. Added at Pogi's request after the bell opened an order from another branch and showed "Order not found" (fixed for orders on the hotfix branch).



1. **Items get a "stocked at" list**, like a product's "sold at" list. The item stays one shop-wide catalog entry (so transfers and shop-wide reports still work); the list says which branches carry it. Stock alerts then name their branch.
2. **Purchase orders and stock transfers carry their branch** in the data the page gets (`BranchId` / `BranchCode`; transfers already have from and to branches). Their by-id lookups reach any branch the person may use, the same fix as `GetOrderByIdHandler`.
3. **Opening a record by link switches branch.** The Angular `BranchService.switchForRecord(branchId)` (built for orders) is called after the record loads; it does nothing when All branches is selected, the branch is not allowed, or the app is offline.
4. **Not changed:** products, categories, add-ons, customers, suppliers, promotions and users stay shop-wide.

Open questions: should a "stocked at" item with zero stock still show on branches that do not carry it (recommended: hidden, with a "Not stocked here" note when opened by link)? Do receipts, counts and expenses also need the branch switch (recommended: yes, same pattern, after PO and transfers)?
