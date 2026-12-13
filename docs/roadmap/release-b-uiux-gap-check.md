## Release B UI/UX and style gap check: onboarding, white labeling (colours), branch awareness [Review, 13 Dec 2026, docs only]

Companion to [release-b-gap-check](release-b-gap-check.md) (code, SQL, seed, security). This one covers screens, flows, styles,
accessibility and copy for the same three plans (`onboarding-plan` d2ab04d, `whitelabel-plan-v2` 7a8bb94 with the expanded
colour section 5.6, `branch-awareness-plan-v2` 92ea5c1), checked against the app on `release/release-a` (f89b47f). Nothing was built.

How it was checked: the real templates, styles and theme files on `release/release-a` were read (header, sidebar, layout, Shop hub,
Branding page, login, theme tokens, `styles.css`, `theme-cafe.css`, routes, `BrandHandlers.cs`), and the saved screenshots in the
project folder (`header-profile-menu/`, 375 and 820) were looked at. **The app was not run in this cloud session** (no SQL Server),
so anything that needs a live render is marked **to verify** and listed in section 9 as a screenshot task for the build threads.
Severity: **High** = would ship a visibly broken, unreadable or confusing screen, or breaks an existing rule; **Medium** = rework or
inconsistent; **Low** = polish. Each finding has a recommendation. Findings marked (verified) were confirmed in code.

### 1. Colour customisation (white labeling section 5.6), explicit review

What the plan gets right: two colours on a fixed neutral base, derived values computed on read, contrast rules enforced from one shared
case file, scoped live preview, colours-only reset, status colours and charts never tenant coloured. The points below are what the
real stylesheets add.

**High**

- **C1. Every existing shop would turn brown on deploy (verified).** `BrandDefaults.PrimaryColor` is `#6f4e37` and is stored on every
  shop at creation, so "has a colour" cannot be told from "never chose one". Once `branding` is granted (Pro and Business, so the pilot
  shop included), the green Default-style app becomes brown overnight, and the plan's own seed even lists the main shop as "current
  brown". Q20 ("keep brown only for shops that already saved it") does not help because they all "saved" it.
  Recommendation: the colour column means "custom colour" only when it differs from the default **and** the brand was edited
  (audit row `ShopBrandUpdated` touching the colour). Backfill sets the untouched default to NULL in the build's SQL script, the editor then shows "Currently
  using: Default green". Test on the staging seed: main shop looks identical before and after the deploy.
- **C2. The Cafe style paints terracotta in places the tokens never reach (verified).** `theme-cafe.css` hard-codes `#b4532a` in the awning
  stripe (`.app-shell::before`), in the bean pattern background, the receipt frame and `--sidebar-active-bg` (`#f1e4cf`), and sets DaisyUI `--color-accent`
  (`#d9a05b`). The plan's "where it must apply" list names buttons, tabs, links and so on, but not these. A teal Cafe shop (the seeded
  Kapeng Tagpuan) would show teal buttons under a terracotta awning, which looks like a bug, not branding.
  Recommendation: turn the awning, pattern tint, sidebar active tint and focus accents into tokens derived from the shop colour (`--awning`, `--brand-tint`),
  and add them to the build checklist. Cafe-only tokens that stay fixed (paper greys, `--shell-bg`) are fine.
- **C3. White text on the primary button is hard-coded (verified).** `.app-btn-primary` and the round button in `styles.css` (lines 193 and 345) use
  `text-white`, and so do about five templates that put `text-white` on `bg-brand`. There is no `--brand-on` token yet, so the plan's promise
  that a yellow or orange primary gets dark text only works if every one of these is migrated. Recommendation: add `--brand-on`
  first, replace each `text-white` that sits on `bg-brand`/`bg-primary` (a grep list in the build task), and add a Playwright check that screenshots
  a yellow shop's primary buttons, disabled state included (disabled uses grey, so it keeps its own contrast).
- **C4. About 70 templates use DaisyUI `primary` classes, and Default style never sets `--color-primary` (verified).** In Default style those render
  DaisyUI's own blue-violet today (modal buttons, inputs, some links), only Cafe overrides it. If the new palette sets `--color-primary` only for shops with a custom colour, then
  those shops get teal where everyone else still has blue-violet, and the first "custom colour" screenshot will look inconsistent in places nobody has noticed.
  Recommendation: in phase 3, set `--color-primary` in the Default style to the green brand for **everyone** first (one visible change, reviewed once with screenshots of
  the 71 files' main screens), then the palette overrides it. Same for `--color-secondary` and `--color-accent`.
- **C5. Focus rings use see-through colours (verified).** About 80 places use `ring-brand/20` or `ring-brand/40` (the Branding page inputs, header avatar, sidebar). A tinted
  ring on white can never reach the plan's 3:1 rule whatever colour is chosen, so the "focus ring >= 3:1" promise is only true for the 2 px
  outline in `styles.css:158`. Recommendation: define `--focus-ring` (solid, derived) and switch the `ring-brand/*` focus utilities to it in one sweep (a lint
  grep so new code cannot add them back). Keep `/20` only for non-focus glows.

**Medium**

- **C6. Contrast is only checked against `--surface`.** Brand-coloured links and text also sit on `--shell-bg` (Cafe `#f6efe2`), on `gray-50/100` rows and on the new
  `brand-tint`. Recommendation: derive `brand-ink` against the darkest background it appears on in that style (a list per style in the shared case file), not the
  card surface, and cover Cafe with its own cases. If a dark style is ever added (`themes.ts` allows one), the same derive step must take the style's own surface and flip direction; write that
  into the plan so nobody hard-codes "lighter background".
- **C7. The accent colour has almost nothing to colour.** Today no screen uses a secondary colour; the plan lists small badges, a customer-page highlight, receipt rules and a row stripe. An owner
  who picks an accent and sees no change will think it is broken. Recommendation: ship **primary only** in the first build, keep the column and API field for later, and add the accent when
  at least three visible places use it. If it stays in, the preview must mark exactly where it appears.
- **C8. Toggles and checkboxes do not follow the colour (verified).** 14 toggles are `toggle-neutral` (black), 6 are `toggle-primary`, 1 checkbox is `checkbox-primary`. The plan's checklist says toggles follow the brand, so
  after the change the app would have black and coloured toggles side by side. Recommendation: decide one rule. Suggest: settings toggles stay neutral (current look), the six `primary` ones become neutral too, and only radios/checkboxes in
  filters and pickers follow the brand.
- **C9. Login submit is a black button (`app-btn-dark`, verified),** so "login button" on the plan's apply list is wrong. Decide: keep black (calm, brand-independent) and let the logo, headline
  and a brand underline carry the shop colour. The login art orbs and the awning are Cafe-only decoration and need the same token treatment as C2.
- **C10. Flash of the wrong colours at start-up.** `BrandService.load()` runs after login, so today there is nothing to flash. The plan caches the brand and applies it from `APP_INITIALIZER`, which still runs after first paint:
  the user sees green, then teal. Recommendation: write the derived palette (and logo URL) to `localStorage` on every successful load and apply it from a tiny inline script in `index.html` (before Angular), reserving the logo box size to avoid layout shift. Only apply when the cached
  shop id equals the device's last shop (the plan's rule), otherwise neutral.
- **C11. "Try on the whole app" (60 seconds, in memory) is risky.** It changes `<html>` variables while the owner is mid-edit, so a timer that expires while they are typing a hex code, a route change that does not clear it, or a second tab can leave an unsaved palette on screen.
  It also adds a bar to a header that already stacks offline, subscription, update and impersonation banners (see X4). Recommendation: no timer; the bar stays until Cancel or leaving the page, with `aria-live` text "Previewing your colours. Nothing is saved." and a clear
  Save/Cancel; clear on route change, logout and impersonation start; disabled while impersonating.
- **C12. Preview that is not the real component.** The preview panel (mini header, button, link, row, badge, toggle, input, customer card, receipt header) is built from copies, so it can drift from the app. Recommendation: render the real shared classes (`app-btn-primary`, `badge`, a real
  `order-receipt` header) inside the scoped panel, and add a spec that fails if a listed class in the preview is not defined in `styles.css`. Scoped CSS variables do work with the Tailwind `@theme inline` setup used here (tokens resolve through `var(--brand)` at use), so no
  second theme is needed; confirm with a screenshot, plus one for DaisyUI `--color-primary` inside the panel.
- **C13. Platform admin area and impersonation.** The platform area must stay WTF branded (Q16), but it runs in the same shell, and `BrandService` sets variables on `<html>`. Impersonating a shop applies that shop's palette, leaving impersonation must restore neutral, and the
  platform Brand tab editor needs the same scoped preview. Add to the apply checklist: platform routes always neutral; "exit impersonation" clears the palette (test).

**Low**

- **C14. Colour copy.** The existing error ("Use a colour like #6f4e37.") shows a brown example as if it were the recommendation and says nothing about why. Plan wording is better ("too light for white text. Try #8a5a3c."); with C3 the message changes to "too light to see on white" or
  is replaced by the automatic dark text. "Currently using: Default green" must read "Default terracotta" under Cafe, and a downgrade banner needs its own copy ("Your plan no longer includes brand colours. Your colour is saved and will come back if you upgrade.").
- **C15. Transition timing.** The style switch already cross-fades at 0.35 s ease (`theme-styles.css`), buttons use 150 ms, drawers 300 ms. The plan says 200 ms ease-out for colour changes. Use one rule for the palette: reuse the existing `theme-transition` class but at 200 ms ease-out for palette changes, and keep
  the reduced-motion guard it already has.
- **C16. Swatch grid details.** 12 swatches must include both style accents, be tested against C6 per style (a swatch valid in Default may fail on Cafe's cream), be buttons with an accessible name ("Teal, #0f766e") and a visible selected mark that is not colour alone (check icon). Keep 44 px targets at 375 (existing icon buttons are 36 to 40 px, so new controls will look larger than their neighbours; acceptable, mention in the style notes).
- **C17. Colour field keyboard use.** Native `<input type=color>` opens an OS dialog with poor keyboard and screen reader support; the hex field must be the primary accessible path, with the contrast result in an `aria-live="polite"` line and focus kept on the field after "Use #xxxxxx".

**Where the palette must be screenshot-checked (build thread list).** Dashboard, New Order (cart, add-on dialogs), Orders list and details, Kitchen board (status colours must **not** change), Inventory list and editors, Management hub, Branding page itself, Reports (charts fixed), Notifications/Alerts, login (Default and Cafe), customer order link page, 404, receipt image, a modal with `btn-primary`. Fixture shops: teal+Cafe (Kapeng Tagpuan), indigo+Default (Hiraya), a yellow primary, and a near-white primary (rejected). Three widths each.

### 2. Onboarding: screens and flows

**High**

- **O-1. `/setup/welcome` collides with an existing route (verified).** `app.routes.ts` already has `setup`, `setup/suppliers` and `setup/:kind` (the catalog "Setup lists"), so `/setup/welcome` would match `:kind`. Besides the router, the word "Setup" already means catalog lists in the sidebar and hub, so the
  wizard, the "setup checklist" and "Setup lists" would be three things with one name. Recommendation: put the wizard at `/getting-started` (the public invite page stays `/welcome/:token`), title the checklist "Getting started", and keep "Setup" for lists only.
- **O-2. The first order is blocked by an empty POS.** Starter products are created hidden until Publish. An owner who skips the menu step lands on New Order with an empty grid and no word about why. Recommendation: the POS empty state for Owner/Admin shows "Your menu is empty. Add products or publish your starter menu." with the two buttons, for other roles "Ask your manager to publish the menu". Same empty state for
  the customer link page ("This shop has no items yet"). Check the existing empty states for New Order (**to verify**), they likely just show an empty grid.
- **O-3. Wizard step 1 embeds the colour editor, which needs its own sticky bar and preview.** At 375 the colour card wants a preview below the form and a sticky Save/Discard bar, the wizard wants its own bottom bar (Back, Skip, Next): two stacked bars, two dirty states, two "Discard Changes?" sources.
  Recommendation: the wizard shows the logo upload and the 12-swatch row only (no hex field, no preview, no "try on the app"), saved by Next; the full editor stays on the Branding page, reachable from a checklist row "Choose your colour". Extract the logo and swatch pieces as shared components so the page and the wizard use the same code (the plan already says reuse, but the page is one big form, so reuse means extraction first).
- **O-4. The public welcome page is unbranded and has wrong copy for an expired link.** It shows a shop name only, but the shop has not set a brand, so first contact is the product look and a plain name. The expired page says "Ask the shop that invited you", but the visitor *is* the shop; the inviter is WTF. Recommendation: the invite lookup returns the same public brand object (logo, colour, name) so the page matches the shop from the first second (a new shop with no logo shows a monogram); the dead-link page says "This link has expired. Ask WTF POS for a new one" with the support contact from one setting (phone or Viber), not an email, since there is no sender.

**Medium**

- **O-5. Checklist, "Needs attention", envelope and bell compete.** The header already has three icon buttons (staff messages, needs attention, bell). A fourth setup nudge would crowd 375. Recommendation: the checklist is a card only (dashboard and Management hub), no header badge and no push; the bell never carries onboarding rows. Dashboard slot: above the KPI tier, collapsed to one line (progress and "Continue") at 375, full card at 820 and up. Never over the greeting row.
- **O-6. Dismissed checklist is unfindable.** "Comes back from the Shop page" but the Shop hub has only Branding and Plan and billing cards. Add a hub card "Getting started" (visible while incomplete and hidden) rather than a hidden link.
- **O-7. Password rule inconsistency.** The welcome page asks for 12 characters, but the change-password dialog still accepts 8, so the owner can immediately weaken it, and every staff account keeps 8. Show the same hint and the same rule on the change-password dialog (copy only, enforcement is Question 8 of the plan). The live rule list should announce on blur or on submit, not on every keystroke (`aria-live="polite"` per keystroke is noisy); keep show/hide with a labelled toggle.
- **O-8. The terms checkbox links to nothing** (no legal text yet, plan question 14). A required checkbox with a dead link is worse than none. Hide the checkbox until the text exists; do not ship a placeholder link.
- **O-9. Wizard step 3 "generated first password shown once" for staff** goes against the invite idea for owners and is typed into chats. Show it in the existing secret dialog (copy button, "shown once"), same component as the platform page, and offer "Send a setup link instead" later. Add "Add later" as the default focus.
- **O-10. Wizard mechanics.** Step state is server-side but the URL step is client-side: define deep links (`/getting-started/menu`), what Back does on step 1 (leave, with "Discard Changes?" only if dirty), focus to the step heading on change, `aria-current="step"` on the progress header, `role="progressbar"` with a text value on the checklist (the plan says "ring or bar": use a bar, there is no ring component in `shared/components` and `donut-chart` is not meant for this).
- **O-11. Hidden starter products read as "Inactive".** The Products list shows Active/Inactive chips. A starter product is `IsActive = false`, so the owner sees "Inactive" next to a banner saying "hidden until you publish". Use one word: chip "Hidden" for starter products awaiting publish, banner and confirmation use the same word, and the publish dialog lists the count (as planned).
- **O-12. Platform pages.** New top-level "Onboarding" (and later "Requests") list in the platform nav; check the platform nav and mobile bottom bar for room (**to verify**, there are already tenants, plans, billing, audit). Reuse `platform-chip`, sortable headers and the filters drawer as planned. The invite link dialog needs a **QR** and there is **no QR library in `package.json`**; white labeling's "Share" card needs one too. Pick one small library once (or generate in a shared `app-qr-code`) and decide the licence.

**Low**

- **O-13. Strings.** "Set password and start" fine; "Skip for now" vs "Hide for now" vs "Dismiss" are three words for similar actions. Use "Skip for now" in the wizard and "Hide" on the checklist, with one tooltip.
- **O-14. Offline.** Wizard and checklist need the network; show a calm inline "You are offline. Setup needs a connection" in the card rather than nothing (the plan says errors are silent, which leaves a blank card).
- **O-15. First-run focus and zoom.** Welcome page at 375 with the on-screen keyboard: the primary action is in a bottom bar (planned) and the keyboard covers it; make sure the bar sits above the keyboard (`visualViewport`) or lives in the page flow. 200% text zoom check on this page since owners open it from Viber on a phone.

### 3. White labeling: screens other than the colours

**High**

- **W-1. The Branding page is already a mixed settings page (verified).** Today it holds Logo, Details (incl. the colour text field), Kitchen (board, alerts, push, target minutes), Tax and discounts (Senior/PWD, VAT) and more, all in one form with one Save. The plan adds Identity, Contact and receipts, Look, Share and White label cards on top of it, plus each new card has its own plan gate. That is roughly nine cards in one scrolling form, one dirty state, one permission (`brand.manage`) for kitchen settings and colours alike.
  Recommendation: split in the Shop hub (it already exists with Branding and Plan and billing cards): **Identity and contact**, **Look** (colours, icon, login text), **Receipts**, **Operations** (kitchen, tax, discounts, void rules). Each is its own route with its own sticky bar and "Discard Changes?". Rename the existing card "Branding" so it matches the plans: pick "Brand" (what the plans say) or "Shop look" and use it everywhere (page title, hub card, plans, tests).
- **W-2. Header and sidebar real estate.** 375 header: shop name (`text-2xl`, truncates), branch chip (max 28 on phones), staff envelope, attention, bell, avatar (seen in `header-375.png`). At 820 the sidebar is **collapsed to 84 px** (`w-21`), where the name shows as the three letters of "WTF" (`branch-dropdown-820-collapsed.png`). A 32 px logo mark plus a name cannot fit in either place. Recommendation: spec the three states explicitly: 375 header = logo mark (monogram if no logo) + name truncated, name drops first; 820 collapsed sidebar = logo mark only (or monogram), name in `title` and `aria-label`; 1024+ expanded = mark + name. A monogram fallback is needed or shops without a logo lose their name in the collapsed view.
- **W-3. The "820 overlap" is not reproducible from the code, so verify first.** The mobile header is `sm:hidden`, the sidebar brand already has `truncate` and `title` (a comment says it "truncates instead of being clipped"), so the Release A overlap with the Order Details title is either in another component (page title and the order details header row) or already fixed. **To verify** with a 100-character name at 820, expanded and collapsed sidebar, on Order Details; do that before building the logo, and keep the repro screenshot as the regression test.
- **W-4. Public pages need the same shell.** Login, 404, "link invalid", "shop unavailable", customer order page and onboarding welcome each repeat `<img src="/assets/images/logo_new.png" alt="WTF Logo">` (verified in `login.html`, `not-found.html`, `public-order.html`). Build one `app-brand-mark` (logo or monogram, sizes, `alt`, link rules) and use it everywhere including the new welcome page; otherwise there will be six variations of logo size and alt text. The login also has a fixed "POS PORTAL" pill and a screen-reader title "Sign in to WTF POS": decide what happens to both (pill becomes the headline field, sr-only title uses the shop name when known).

**Medium**

- **W-5. Login layout for a wide logo plus headline plus footer plus "Powered by".** Cafe has a centred layout with art; Default has a two-column desktop layout (brand left, card right). Specify where each new element goes in each style at 375, 820 and 1440, including a very wide logo (rule: fixed height, `object-contain`, max width 60% of the column) and a very long headline (2 lines, then clamp).
- **W-6. "Powered by" placement** on login, customer page and receipt for Starter/Pro; its colour must not follow the shop colour and must pass contrast; on the receipt image it is one line at the bottom. Add to the fixture matrix (Business shop has none).
- **W-7. Image upload cards.** `app-image-upload-card` needs: drag and drop and file picker, a progress state, a rejected-file message that says which rule failed ("Icon must be square and at least 512 px"), a crop-safe-zone illustration, preview on white **and** on the shop colour, remove with confirm, and keyboard operation of the hidden file input (today the Branding page uses a `<label>` styled as a button; the input is `hidden`, so keyboard and screen reader users cannot tab to it: verified).
- **W-8. Share card.** Login link with Copy and QR: add a "Copied" confirmation (alert component), a QR download, and the honest PWA limits text as an expandable note, not a wall of text.
- **W-9. Receipt live preview** uses the real `order-receipt` component: confirm it is fine to mount at 375 (it is an image-render component with fixed width). Scale it with CSS transform, not by shrinking fonts, and show "Preview" not the real totals.
- **W-10. Gated cards.** "Not in your plan" state inside a card needs a smaller version than the full page (`not-in-plan` is a page). Reuse its copy and plan name, add an upgrade contact that matches the plan page, and hide the card entirely for roles without `brand.manage`.
- **W-11. Style start versus personal style.** A shop sets the starting style, but each person can still change their own (palette icon in the sidebar bottom). Say so on the tile ("Staff can change their own style"), and decide what existing devices do (they keep their saved style; only new devices follow). Otherwise the owner changes the tile and sees no change.

**Low**

- **W-12. Name wording across surfaces.** Today the app says WTF in the header, "WTF POS" in the title and PWA, "WTF Logo" as alt text. After the work, `alt` = shop name only when the logo has no visible name next to it, else empty (plan says this); check the existing specs that assert "WTF".
- **W-13. Document title** `{shop} POS` while offline and before the brand loads falls back to the cached name, never an empty tab title.
- **W-14. Installed app honesty.** The "installed app" note must also show on the Android build (name fixed), or the owner expects the launcher icon to change.

### 4. Branch awareness: screens and flows

**Medium**

- **B-1. Grey rows must still be readable.** "Greyed" not-stocked rows risk using `opacity-50` text on grey, which fails 4.5:1 for information that matters. Use normal-contrast text (`text-gray-600`), a text label "Not stocked" and an icon, no reliance on opacity. Same for locked branch rows (accessible reason text visible, not only a tooltip).
- **B-2. Chips and badges at 375.** "Stocked at" chip ("All 3", "Makati, BGC"), branch code chips in bell/Alerts rows, a branch badge on purchase orders, and the existing status chips can wrap. Rules needed: show at most two codes then "+2", chips never wrap the row title, use the neutral shared `badge` (not the shop colour, so custom colours cannot make it look like a status), and the bell row layout keeps the time visible. Add a three-branch plus long-name fixture to the screenshot set.
- **B-3. Auto-stock confirm uses "Yes/No" wording.** The copy "BGC does not stock Cold Brew Keg yet. Stock it there?" is fine as text, but the buttons must name the action ("Stock it at BGC and transfer", "Cancel"). Use the shared `confirm-dialog` or the inline alert pattern the transfer form already has (**to verify** which one the form uses), not a new one, and keep focus management (dialog returns focus to the form submit).
- **B-4. One "not found" message for all cases** ("We could not find that record in your branches") is right for security but differs from today's "Order not found" for orders. Make orders, purchase orders, transfers and items use the same sentence and the same shared not-found component, with a "Back to list" action, so the user is never left on an empty page. Add it to the copy table.
- **B-5. `?focus=` highlight.** A ring that fades in 200 ms ease-out and `aria-current` is planned; the colour must come from a neutral or `--focus-ring` token (not hard-coded brand) so it survives custom colours and Cafe. Respect `prefers-reduced-motion`, scroll the row into view below the sticky header, and move keyboard focus to the row (not only a visual ring). On 375 the row may be inside paging: the highlight must survive loading the right page.
- **B-6. Branch picker component and its two homes.** Product editor "Sold at" and item editor "Stocked at" look almost the same and mean different things (where sold, where tracked). Use different titles and helper text, same component, and show both cards' selected summary the same way. The component's `locked` row needs the existing "Not your branch" wording. Keep the existing `data-testid`s as planned, and add the legend/aria rules from the plan to the extracted component, which today is inline markup without them (verified: Sold at is inline in `product-editor`).
- **B-7. Item list and drawer.** The filters drawer gains "Stocked at" facets and a "Not stocked here" switch: confirm the drawer's section order at 375 (a long facet list for 5 branches), the active-filter count on the Filters button includes the switch, and the switch label states its effect ("Show items not stocked here"). Under All branches the "Stocked at" column needs a sortable header (shared `sort-header`), like Branch on purchase orders.
- **B-8. Transfers page has no detail page.** One list with an inline form; adding "Sent from" and "Received at" facets and the focus highlight to that layout at 375 puts a form, a facet drawer and a highlighted row on one screen. Keep facets in the drawer, form collapsed by default when arriving through `?focus`.
- **B-9. Banner and button on item details.** "Not stocked at BGC. See where it is stocked" with "Stock it here": use the existing `alert` component (info style), put the action inside it, and make sure it does not use brand colour. For a Cashier the banner has no action. Read-only item screens must not show the Save bar.
- **B-10. Product editor warning** ("Iced Latte is sold at BGC but Oat Milk is not stocked there"): inline `alert` warning, one line per ingredient with a link to the item's Stocked at card, capped at 3 with "+N more". Not a blocking dialog (sales must never fail).
- **B-11. Alerts page mute group** "Stock transfers": keep the existing row component and order; default on; wording "Stock arrived at your branch". Count the new group in the Alerts page layout at 375 (the page already has several groups).

**Low**

- **B-12. Not stocked-rows in pickers are hidden.** Add an empty state for pickers where all items are hidden ("No items are stocked at this branch. Stock items from Inventory > Items") with the link for allowed roles, so a new branch with every item unticked is not a blank dropdown.
- **B-13. Single-branch shops** see none of this. Confirm the hub, filters and badges all check `isMultiBranch()` and add one Playwright pass at 3 widths for a one-branch shop that asserts no "Stocked at" text anywhere.
- **B-14. Copy.** "Move or write off the 12 kg in BGC first" and the shorter "BGC still holds 12 kg. Move or write it off first." both exist in the plan; keep one, include unit formatting from the shared formatter, and link "Move" to Transfers and "Write off" to Waste with the item preselected.

### 5. Cross-plan UI conflicts

| # | Where | Conflict | Recommendation |
| - | ----- | -------- | -------------- |
| X1 | **Header and sidebar** | White labeling adds a logo mark, branch awareness adds branch codes in bell rows, the header already has branch switcher, envelope, attention, bell, avatar; onboarding adds a nudge | One spec for the three states in W-2; no onboarding icon; branch switcher stays where it is; build the header change once, before the chips (as the code gap check also says) |
| X2 | **Shop hub and Branding page** | White labeling adds five cards to a page that already mixes brand, kitchen and tax; onboarding's wizard step and "Getting started" also need the shop details and the colour | Split into four pages in the hub (W-1) and name them once ("Brand", not Branding/Brand/Look/Shop page); wizard uses extracted pieces (O-3); add a "Getting started" hub card (O-6) |
| X3 | **Settings and menu entries** | Sidebar has Management hub and Inventory; new entries: platform Onboarding/Requests, Shop hub cards, Getting started, "Stock transfers" mute row | List all new entries in one table before build (route, role, plan, sidebar or hub, mobile dock or not) and add to `RouteTableTests`/sidebar specs together |
| X4 | **Banner stack** | Offline banner, subscription banner, update banner, impersonation bar, plus the colour preview bar and the checklist | Define a priority and a maximum of two visible: impersonation and offline first, preview bar replaces the subscription banner while open, checklist is a page card not a bar. Test with offline + impersonation + preview at 375 |
| X5 | **Wizard versus checklist** | Both ask for shop details, menu, staff; wizard step 1 holds logo and colour, the checklist also has "logo and colour" | Same step keys and the same screens; the wizard is just the first pass over the checklist, the checklist row always deep-links to the same screen; one `OnboardingRules` list feeds both (the plan already says so, make the UI say it too: same labels) |
| X6 | **Branch picker placement** | Header switcher (active branch), item "Stocked at", product "Sold at", wizard (never mentions branches unless `MaxBranches` > 1), checklist optional row | One component `app-branch-picker` for the two editor cards; the checklist branch row only when `MaxBranches` > 1, and then it opens Branches, not a picker; never show a picker to a single-branch shop |
| X7 | **Brand colours versus branch and status colours** | Branch chips, status chips, "Stocked at" badges next to custom brand colour | Chips and badges are always neutral or status colours, never `bg-brand`; document it in the style notes so the next feature does not use brand for meaning |
| X8 | **Public pages** | Welcome page (onboarding), login and customer page (white labeling), "shop unavailable" | One `app-brand-mark` plus one `app-public-shell` for all public pages (W-4), same loading and error states |
| X9 | **Push and bell** | White labeling changes push title and icon, branch awareness adds branch to payload and rows, onboarding adds platform nudges | Bell rows: icon, text, time, branch chip (multi-branch only); push: shop name as title. Onboarding nudges are platform-side, not in the shop's bell |
| X10 | **Dirty state and "Discard Changes?"** | Three plans add edit pages and a wizard | List every new edit route in the `unsaved-changes` guard spec; wizard Back, Branding sub-pages, item Stocked at card (a card on an existing edit page, covered by that page) |
| X11 | **Animations** | Palette change, wizard step slide, focus highlight, preview bar, checklist collapse | All 200 ms ease-out with the reduced-motion guard that exists in `styles.css`; note the existing style cross-fade is 350 ms and buttons 150 ms, so state the rule "200 ms for new motion" and leave the old ones |

### 6. Accessibility summary (all three plans)

- **Touch targets:** plans ask for 44 px; existing header icon buttons are 36 to 40 px. New controls at 44 px are fine; do not "fix" old ones in these slices.
- **Focus:** C5 (solid `--focus-ring`); the logo link needs a visible ring and a label ("{shop} home"); the header `<a>` today has no `href` or `routerLink` (verified), so it is not focusable at all; making it a link is a small improvement, remember "Discard Changes?" when it is used to leave an edit page.
- **Contrast:** derive per style (C6), brand text on tint, grey not-stocked rows (B-1), "Powered by" text, swatch selected mark.
- **Screen readers:** `alt` rules for logos, `aria-live` for the colour result (polite, on change after a short debounce), wizard progress (`aria-current`, text value), branch picker fieldset and legend, chips with full text in `title` or `aria-label` ("Stocked at Makati and BGC").
- **Keyboard:** hidden file inputs (W-7), colour picker (C17), wizard Back/Skip/Next order, `?focus` row focus (B-5), dialog focus return.
- **Colour independence:** every status or branch meaning has text or an icon, swatches show a check, brand preview never the only signal.
- **Zoom and reflow:** 200% zoom and 320 px reflow for welcome page, wizard and the colour card.

### 7. Cafe versus Default, dark, tablet, offline

- **Cafe versus Default:** C2 (awning, pattern, sidebar tint), C4 (DaisyUI primary), C6 (contrast against cream), the receipt frame colour, serif headings on the new cards (they use the shared `h2` styles, so no extra work), and Cafe-only art on login. Every new screen is screenshot in both styles and, for colour, with one custom colour in each.
- **Dark:** there is no dark style today and the plan excludes it. Keep it that way, and write the C6 note so a future dark style does not break the derive step.
- **Tablet (820):** collapsed sidebar (W-2), two-column colour card with the sticky preview (check that "sticky" works inside the existing scroll container `app-content`, which scrolls itself, **to verify**), wizard as a card, welcome page centred.
- **Offline:** cached brand and palette applied before Angular (C10), colour editing preview works offline but Save does not (disable Save with the existing offline wording, not an error toast), wizard and checklist show the offline message (O-14), stock screens stay online-only as planned (say "needs a connection" in the empty state, not a spinner), the branch switch by link does nothing offline (plan) and should say so in a toast.

### 8. Gaps by severity, one line each

**High:** C1 existing shops turn brown; C2 Cafe awning/pattern ignore the colour; C3 `text-white` on brand; C4 DaisyUI primary not set in Default; C5 see-through focus rings; O-1 `/setup/welcome` route collision; O-2 empty POS after skipped menu; O-3 colour editor inside the wizard; O-4 unbranded welcome page and wrong expired-link copy; W-1 one overloaded Branding page; W-2 header/sidebar logo layout; W-3 verify the 820 overlap first; W-4 six copies of the logo markup.
**Medium:** C6 to C13, O-5 to O-12, W-5 to W-11, B-1 to B-11, X1 to X11.
**Low:** C14 to C17, O-13 to O-15, W-12 to W-14, B-12 to B-14.

### 9. Screenshot and verification tasks for the build threads

None of these were possible in this cloud review. Run them on staging or a throwaway database at 375, 820 and 1440, looking at the images (not only automated checks), save under the project folder (`release-b-ui/<plan>/<screen>-<width>.png`).

1. 820 and 375 header with a 100-character shop name, wide logo, tall logo, no logo (monogram), three branches, expanded and collapsed sidebar; Order Details at 820 (W-3).
2. Default and Cafe, default colour and custom colour (teal, indigo, yellow): dashboard, New Order, Orders, Kitchen board, Inventory, Branding pages, Alerts, login, customer link page, 404, receipt (C-section list).
3. Scoped preview panel with DaisyUI classes, and the "Try on the whole app" bar with offline and subscription banners (C11, C12, X4).
4. Colour card at 375 with the on-screen keyboard open, sticky bar and preview order; at 820 sticky preview inside the scroll area.
5. Welcome page (valid, expired, used) at 375 with keyboard and 200% zoom, wizard steps 1 to 3, checklist card (collapsed, expanded, 100%), empty POS (O-2), Products with hidden starter products.
6. Stocked at card, item list chips and drawer, item details banner, purchase order and transfers (focus highlight, auto-stock confirm), bell and Alerts rows with branch chips, one-branch shop (B-13).
7. Contrast pass on every new colour pair per style (C6), keyboard-only walk of the colour card, wizard and picker, and a screen reader pass on the wizard progress and the colour result.

### 10. Questions this review adds (each with a recommendation)

| # | Question | Recommendation |
| - | -------- | -------------- |
| 1 | Existing brown default: treat the untouched default as "no custom colour"? | Yes, backfill to NULL (C1) |
| 2 | Ship the accent colour in the first build? | No, primary only until three places use it (C7) |
| 3 | Settings toggles neutral or brand coloured? | Neutral; convert the six `primary` ones (C8) |
| 4 | Set DaisyUI primary to the brand green in Default for everyone? | Yes, once, with screenshots (C4) |
| 5 | Split the Branding page in the Shop hub? | Yes, four pages and one name (W-1) |
| 6 | Wizard route and name | `/getting-started`, "Getting started"; keep "Setup" for lists (O-1) |
| 7 | Colour in the wizard | Swatches and logo only; full editor from the checklist (O-3) |
| 8 | Support contact for expired invite page and Starter plan gating | One support phone/Viber setting (O-4, W-10) |
| 9 | QR library | Choose one small library once, shared by invite dialog and Share card (O-12) |
| 10 | Banner priority | Two visible at most, order in X4 |

Nothing in this review is built, and no decision here overrides the three plans: where a plan and this file disagree, Pogi's answer on the question above decides, and the plan file is updated at that time.
