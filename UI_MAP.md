# UI map — Kan

**Step 12 (D61–62):** `/stock/receive` keeps ordinary receipts and adds Track batches and expiry, code, optional production/expiry dates and integer lot cost. Multiple lots for one SKU remain separate lines. Owner/manager saves one atomic receipt; attendants are refused. `/stock/batches` requires an unlocked till and reads only its branch. It shows ledger-backed quantities/costs/dates, legacy-review labels, negative-lot/unallocated warnings, and reasoned batch counts for stock managers. Expired lots are excluded from automatic sale allocation; shortage warnings do not hide receipt access or block sales. Owner void keeps original lot links/costs. Warehouse selection remains Step 13; no printer/barcode/GPS required.

**Step 11 (D59):** `/app/products/bulk-csv` is owner-only and imports CSV or plain-value Excel .xlsx into the current till branch. Header template, bounded file/row count, whole-file validation, explicit duplicate skip and preview precede one atomic product/opening-ledger/outbox commit. Codes in Excel must be Text. `/app/products/copy-branch` copies selected same-business products into the current branch, preserving the device binding. Local branches work offline; cloud branches require the owner account session and explicit owner PIN at confirmation. Variants require their base, target stock starts at zero, no receipts/stock movements are copied. Existing names/codes are skipped without updates. Cloud preview detects changes and checks business SKU quota transactionally.

**Step 10 catalogue (D58):** `/app/products` requires an unlocked owner/manager of the local branch. Create/edit/archive/restore, fixed units including metre, brands, reorder levels and independent linked variants use the shared catalogue transaction. The till `/stock/new` shortcut uses the same service/unit list and refuses fractional input. Opening quantity appears only on new SKUs; stock later changes through Receive/Adjustment. Units lock after movements/sales. Optional SKU/QR text and numeric barcode lookup work on Sell, including leading zeros. Raster upload/preview/removal works offline; private cloud photos populate local caches. Backups report images not yet cached; external HTTPS images remain links. Search/filter and 24-item pages bound the list. Bulk/import remains Step 11; camera/physical scanner acceptance remains Step 50.

**Step 03 addition (2026-11-26):** `/app/workspace` is the cloud-session landing after owner signup/sign-in. It shows the authenticated business and first branch, retry/sign-out states and existing-till link. It does not unlock local books. Step 05 adds Connect till links to `/app/business/pair?shop=<id>`; owner session and PIN authorize atomic installation, then `/pin` unlocks the paired branch offline. `/app/signup` and `/app/business/create` resume an existing signed-in workspace; incomplete form details persist in this tab without passwords.


This file has two parts:
- **Part A (R1, new):** Kan public site + dashboard shell. These are the screens to build now.
- **Part B (preserved):** the offline till screens. Unchanged except the brand name in copy; reused from R3 onward.

Full scope: `KAN_SCOPE.md`. Decisions: `DECISIONS.md` D40–D51.

**Current D51 correction:** local dashboard books require an active owner PIN and are scoped to the selected shop. Storefront links are owner-only local previews, not public ordering. `/api/store/orders` returns 503 without creating an order. Cash expenses require an open shift and reduce expected till cash. JSON backups include every business table; replacing existing books requires an owner and clears cloud pairing credentials; Step 09 adds a guarded empty-browser restore entry.

---

# PART A — Kan public site + dashboard shell (R1)

Viewport **360×800 first**, then 375, 412, desktop. Tap targets ≥44px. High contrast, readable outdoors. English only.

**Honesty rule:** no invented revenue, orders, customers, testimonials or charts. Every unbuilt feature is labelled `Coming soon` or `With partner`. Dashboard panels show real empty states with a next action.

## A0. Public marketing

| Route | Sections / copy |
|---|---|
| `/` | Sticky header (Kan mark; Features, Supported businesses, Pricing, Devices, Help; `Open your till` → `/pos`, `Go to dashboard` → `/app`). Hero: eyebrow `Built for Ugandan shops`, H1 `Your shop, in one place.`, subhead, two CTAs, dashboard preview mock with **empty** panels. Pillars grid (POS, Stock, Deni, Payments, Online store, Analytics) with state badges. `One platform` module strip. `Supported businesses` teaser. Pricing teaser. Download buttons marked `Coming soon`. Refer-a-friend + newsletter marked `Coming soon`. FAQ via `<details>`. Footer with legal links. |
| `/features` | Full module list from `KAN_SCOPE.md` §2.3 with state badges and one-line honest descriptions. |
| `/supported` | 16 verticals with state badges; no invented outcomes. |
| `/pricing` | Five tiers (Basic, Growth, Scale-Up, Premium, Enterprise) with staff/branch/SKU caps; monthly/quarterly/6-month/yearly toggle UI; **indicative** UGX prices clearly marked; trial + cancel copy. |
| `/devices` | Cash register, thermal printer, barcode/QR scanner, cash drawer; specs; prices `On request`. |
| `/help` | FAQ (what is Kan, web vs download, trial, cancellation, staff activity) + contact `hello@kan…` placeholder marked to confirm. |
| `/privacy`, `/terms`, `/merchant-terms`, `/account-deletion` | Own-written copy; `[legal entity to be confirmed]` as an explicit placeholder. |

## A1. Dashboard shell (`/app`)

Shared chrome: desktop sidebar + mobile top bar. Nav: Dashboard, Products, Orders, Customers, Reports, Shops, Staff, Billing, Settings. Each page: title, one-line purpose, state badge, and a real empty-state panel.

| Route | Empty-state copy |
|---|---|
| `/app/dashboard` | `No sales recorded yet. Open your till to begin.` |
| `/app/products` | `No products yet. Add stock from the till.` |
| `/app/orders` | `No online orders yet. Your storefront opens with the online store release.` |
| `/app/customers` | `No customers yet. Credit customers are added on the till.` |
| `/app/reports` | `Reports appear after the first closed shift.` |
| `/app/shops` | `One shop connected. Add branches when the platform opens.` |
| `/app/staff` | `Staff accounts open with the platform release.` |
| `/app/billing` | `Billing opens with the platform release. Prices shown on /pricing are indicative.` |
| `/app/settings` | `Settings are managed on the till for now.` |

Sign-in is **not** faked: the shell shows `Accounts open with the platform release` and a link back to the till. If auth lands in R2, replace this honestly.

---

# PART B — offline till screens (unchanged, brand renamed)

Builder: implement screens in this order. Do not add screens that are not listed.

Viewport **360×800 first**. On desktop browsers at 1024px and wider, Sell shows a wider product grid beside a sticky cart. Payment opens in a centered dialog. On smaller screens, Sell uses the compact product grid and bottom cart.

Language: **English only**.

---

## Chrome (every authenticated screen)

**Top bar**

- Shop name (left). Owner with 2+ shops: name is a tappable switcher (Phase 7). Attendant: plain text, no switcher
- Offline/online pill (right): `Offline` / `Syncing` / `Synced`
- If shift is open: small `Till open` text

**Bottom nav (4 items, always)**

| Tab | Route | Who |
|---|---|---|
| Sell | `/sell` | both |
| Stock | `/stock` | both |
| Deni | `/customers` | both |
| More | `/more` | both |

Active tab is obvious. Attendant does not see owner-only buttons inside pages; they still see all four tabs.

---

## 0. First run — `/setup`

Shown if local DB has no shop.

**Create business (device 1)**

- Business / owner name
- First shop name (e.g. Nateete)
- Owner PIN (4–6 digits) + confirm
- MoMo number for this shop (optional, `07xxxxxxxx`)
- Primary button: `Create shop`

Then: show a **Shop code** (e.g. `NATEETE-4K2P`) and say:

> This phone is the till for this shop. To watch from a laptop, open Duuka and Join with this code. To add another shop later: More → Shops.

Buttons: `Copy code` · `Continue to till`

**Join shop (device 2)**

- Shop code
- Owner PIN
- Button: `Join shop`
- Requires network. On success, pull data and go to PIN.

Do not allow two different shops in one browser profile.

---

## 1. PIN — `/pin`

- Shop name
- Numpad 0–9, backspace
- 4–6 digit PIN
- On success → if no open shift, `/shift/open`, else `/sell`
- 5 wrong tries: 30s wait (no cloud lockout in v1)
- Link: `This is not my shop` → confirm wipe local (does not delete server)

---

## 2. Open shift — `/shift/open`

- Field: Opening float (UGX integer, default 0)
- Helper: `Cash you put in the box for change`
- Button: `Open till`
- After open → `/sell`

Cannot sell without an open shift.

---

## 3. Sell — `/sell` (most important screen)

### Layout

1. Search box: `Find item` (filters as you type)
2. **Fast movers**: 2-column grid of large tiles  
   Tile: product name, selling price (`UGX 5,000`), optional qty badge if stock ≤ 5 (orange) or 0 (still sellable)
3. Other products: list below if search is empty (name + price). Searching filters everything.
4. **Cart sheet** (bottom, always visible when cart has items)

### Cart

- Lines: name, qty stepper (− 1 +), line total
- Remove line
- Total (big)
- Button: `Charge UGX 18,500`

### Pay sheet (modal)

- Total
- Tender buttons: `Cash` `MTN` `Airtel` `Credit` `Split`
- **Cash:** amount tendered (quick chips: exact, 1,000, 5,000, 10,000, 20,000, 50,000). Show change. Confirm `Record cash sale`
- **MTN / Airtel:** show shop MoMo number if set. Confirm `I received MoMo`
- **Credit:** must pick customer (search/create). Warning if they already owe. Confirm `Put on deni`
- **Split:** add 2+ tenders until remaining is 0. Credit still needs a customer.

Done → brief toast `Sold` → back to empty cart. Stay on `/sell`.

### Rules

- Tap tile adds 1 (or increments if already in cart)
- Stock 0: tile still works, small warning `Stock not counted`
- No customer on cash/MoMo
- Attendant cannot change selling price in v1 (keep it simple). Owner price override is later.

---

## 4. Stock — `/stock`

- Search
- List: name, qty, unit, selling price
- Low stock (qty ≤ reorder, default 5) grouped at top, labelled `Low`
- Tap row → product detail (qty, prices). Owner can edit. Attendant read-only.
- Owner FABs or top actions: `Receive goods` · `Add product`

Attendant: no receive, no add, no adjust.

---

## 5. Receive — `/stock/receive` (owner)

- Add lines: pick product, qty in, unit cost (prefill last buying price, editable)
- Optional supplier text
- Confirm `Add to stock`
- Updates qty and last buying price
- Then back to `/stock`

---

## 6. Adjust — `/stock/adjust` (owner)

- Pick product
- New counted qty (not delta)
- Reason required: `Theft` `Breakage` `Count correction` `Other` + note if other
- Confirm. Writes a stock movement.

---

## 7. Products — `/products` (owner) and `/products/new`

Fields:

- Name
- Unit (select: pc, kg, g, l, ml, packet, dozen, sachet)
- Selling price (UGX)
- Buying price (UGX)
- Opening stock (only on create)
- Fast mover checkbox (appears on sell grid)
- Active checkbox

No SKU barcode field in v1.

---

## 8. Customers / deni — `/customers`

- Search
- List: name, phone, balance (hide zero-balance behind toggle `Show all`; default **who owes**)
- Add customer: name required, phone optional
- Tap → `/customers/[id]`

### Customer detail

- Name, phone, balance
- `Collect` button
- Ledger list (date, sale/collection/void, amount)
- Collect sheet: amount, `Cash` / `MTN` / `Airtel`, confirm

---

## 9. More — `/more`

List of rows:

| Row | Who |
|---|---|
| Close till | both, if shift open |
| Today | both (attendant = this shift) |
| Who owes | both |
| Profit estimate | owner |
| Owner draw | owner |
| Products | owner |
| Receive goods | owner |
| Users & PINs | owner |
| Shop settings | owner |
| Backup | both (export always; import owner) |
| Pair another device | owner (shows this shop’s code) |
| Shops | owner (Phase 7: list, add shop, copy products) |
| Sync now | both |
| Lock | both |

---

## 10. Close till — `/shift/close`

Show:

- Opening float
- Cash sales
- Cash collections
- Draws
- **Expected cash** (big)
- Input: `Counted cash`
- **Variance** live: Exact / Short UGX X / Over UGX X
- MoMo recorded today (info only, not in the box)
- Credit sales today (info)
- Button: `Close till`

After close → `/pin` or a rest screen `Till closed` with `Open again`.

---

## 11. Owner draw — `/more/draw` (owner)

- Amount
- Reason (text, e.g. lunch, home)
- Confirm. Only cash leaving the till in v1.

---

## 12. Reports

**Today** — big numbers: sales total, count of sales, breakdown cash / MTN / Airtel / credit.

**Who owes** — same as customers default.

**Profit estimate** — labelled `Estimate (last cost)`. Not “net profit”. Number + 2-line explanation.

---

## 13. Settings — `/settings` (owner)

- Shop name
- MoMo number
- Reorder level default
- Shop code (read-only) + regenerate (careful, confirm)

**Users:** list name, role, active. Add attendant: name + PIN. Owner can reset attendant PIN.

---

## 14. Backup

- `Download backup` → JSON file `kan-YYYY-MM-DD.json`
- Owner: `Restore backup` → preview branch/export date/sale count → explicit `Restore these books` or `Cancel restore`. Existing books require owner unlock. Empty `/setup` offers restore but refuses any existing books.
- Restore opens PIN with offline use/reconnect guidance, clears session and old credentials, and preserves v3 pending IDs. Sign in to workspace → same branch → `Reconnect local books` → owner PIN twice → unlock as owner and sync. Foreign/mixed local branches are refused.
- Seven real shop days remain pending under D57; see STEP09_RECOVERY_ACCEPTANCE.md.

---

## Empty states (write this copy)

| Screen | Copy |
|---|---|
| Sell, no products | `Add sugar, oil, soap before you can sell. Owner: More → Products` |
| Sell, no shift | `Open the till first. Enter the cash in the box.` |
| Deni, nobody owes | `Nobody owes the shop right now.` |
| Stock empty | `No items yet. Receive goods or add a product.` |
| Offline | `You can still sell. We will send this when the network is back.` |

---

## 15. Owner shops — `/shops` (Phase 7, owner)

- List shops: name, today’s sales, till open/closed
- Tap row: switch current shop, go to `/sell` or `/reports/today`
- `Add shop`: name, copy products from [dropdown], create, show new shop code
- Empty: `You have one shop. Add another when you open a second duuka.`

## 16. Owner home when 2+ shops — `/home` (Phase 7)

Owner with one shop still lands on `/sell`. Owner with two+ shops, on laptop, lands here:

- Grand total today (big)
- One row per shop: name, sales, cash, MoMo, deni outstanding
- Tap row → that shop’s today

Attendant never sees `/home`.

## 17. Batches & expiry — `/stock/batches` (R3, owner)

- List batches for this shop: product, quantity, expiry date, status badge (`no_expiry` / `expired` / `expiring` / `ok`)
- Empty: `No batches yet. Receive goods with an expiry date to see them here.`
- FIFO allocation is used when selling batch-tracked products; expiry never blocks a sale.

## 18. Move stock — `/stock/transfer` (R3, owner)

- From shop / To shop selects, product line list with quantity
- Validate: no same-shop, no empty lines, no duplicate products, positive integer quantities
- Save as `pending`; local stock is not silently mutated
- Warn when the source would go negative; never block
- Empty: `Add two shops before moving stock between them.`

## 19. Payments — `/more/payments` (R4)

- Lists methods with state badges: cash, MTN MoMo, Airtel Money, credit and split are `Available now`; bank transfer, card, gift card and crypto are `Coming soon`.
- Shows totals by method from local tenders (integer UGX).
- Empty: `No payments recorded yet. Complete a sale to see totals here.`
- Manual confirmation only: no card data, gateway credentials or bank connection.

## 20. Public storefront catalogue — `/app/store` and `/shop/[slug]` (R5)

- From the paired branch, the owner selects synced products, confirms the owner PIN, and copies the buyer link after publishing.
- Buyers browse without an account. The grid displays eligible active products with current synced list prices in UGX.
- The owner can update the selection or take the catalogue offline. Buyers can send unpaid requests from the cart in Step 26. The branch inbox shows contact, delivery band, line items and totals. Step 27 adds owner-confirmed reservation, preparation, dispatch, delivery with till cash, and reasoned cancellation. Buyers follow a private status link. Step 28 adds a public name, description, raster logo, colour accent and custom link. Earlier links stay bound to their original branch. Step 29 gives the buyer a separate private feedback link at checkout. After delivery they can submit, optionally consent to anonymous publication, or withdraw feedback. Owners moderate it from Online store.
- Empty: `There are no products available to browse right now.`

## 21. Channels — `/app/channels` and `/discover` (R6)

- `/app/channels`: manage catalogue sharing and open the WooCommerce inbox or Discover merchants. The owner configures the branch directory listing in Online store. Anonymous visitors use `/discover` to find published storefronts by name, category and town.
- `/discover`: public preview directory with search over shops on this device; each result links to its `/shop/[slug]` storefront; `Coming soon` badge explains the public directory opens with cloud sync.
- Empty: `No shops match yet. Add a shop on the till to see it here.`

## 22. Reports and alerts — `/app/reports` and `/app/alerts` (R7)

- `/app/reports`: sales total, count, average basket, daily sales for the last 7 days, by payment method, top products and profit estimate (last cost minus recorded expenses). Honest note that figures come from this device.
- `/app/alerts`: counts and lists for low/out-of-stock, expiring/expired batches and customers with old deni balances, with links to the relevant till screens.
- Empty: `No closed sales yet.` / `Nothing low in stock.` / `No old balances to follow up.`

## 23. Install and hardware — `/more/install`, `/more/hardware` (R8)

- `/more/install`: PWA `Available now` with Add-to-Home-screen steps; Android/iOS/Windows `Coming soon`; warning that clearing browser data deletes local books until backup/sync.
- `/more/hardware`: barcode/QR scanner `Available now` as an optional keyboard wedge. Test scanner shows the last submitted code locally without touching the basket. In Sell, Enter submits one code and clears the field. Ambiguous codes require manual selection. Thermal printer offers a USB test slip. Sales receipts support Print via USB and system printing. Open cash drawer appears on Sell after a cash or part-cash sale. More → Hardware allows no-sale opening with an owner session and fresh PIN. Open register uses /pos. Wide touch displays offer a keypad for opening float, cash tendered and closing count. No hardware is required to sell.
- `/offline`: honest fallback page with an `Open the till` action.

## 24. Business type — `/app/verticals` (R9 wave 1)

- Three wave sections with all 16 business profiles; wave 1 `Available now`, waves 2–3 `Coming soon`.
- Wave 1 profiles can be selected and saved on this device; suggested starter items are shown with an honest note that they are only added when entered on the till.
- Empty starter list for planned profiles unless their workflows are built.

## 25. Wave 2 preview — `/app/verticals/wave2` (R9)

- Honest banner: helpers are built and tested but not enabled in the till; nothing changes stock or books an appointment.
- Live demo tools: pharmacy batch dispensing (expired batches skipped), bakery recipe scaling, salon free-slot count and laundry ticket flow.
- Linked from `/app/verticals`.

## 26. Wave 3 preview — `/app/verticals/wave3` (R9)

- Honest banner: helpers are built and tested but not enabled in the till; they do not create production runs, warranties or deliveries.
- Live demo tools: factory BOM with shortfalls, production batch code, serial validation with warranty expiry, and delivery quote with next state.
- Linked from `/app/verticals`.

## 27. AI, banking and support — `/app/ai`, `/app/banking`, `/support` (R10–R11)

- `/app/ai` and `/app/assistant`: Enterprise owner sign-in and PIN. Groq classifies bounded keywords. Kan displays synced branch figures, date and source. Confirm before opening Reports. No financial actions. Crisis, missing configuration and connection failures return safe messages.
- `/app/banking`: every feature `With partner`; no balances, transfers or wallet numbers are shown.
- `/support`: short counter-focused help, links to legal/data pages, contact marked `[to be confirmed]`.

## Kan-era UI note

The original "do not build" list below was retired by D40–D47: the marketing site, dashboard shell, barcode support, optional printing and inter-shop transfers are now in `KAN_SCOPE.md`. Still not in the UI: dark mode toggle, language switcher, attended email login, EFRIS, and a required barcode/printer.

## What not to build in the UI (retired list, kept for history)

- ~~Landing/marketing page~~ — built in R1
- Charts — later (R7)
- Dark mode toggle
- Email fields for attendants
- Language switcher
- Printer dialogs — optional hardware later
- ~~Barcode scanner~~ — optional in R3
- ~~Stock transfer between shops~~ — built in R3
- Shared customer across shops

## Step 06 — staff lifecycle addition

`/settings/users` is owner-only: name, Manager/Attendant role and numeric PIN; no employee email. Edit/reset, disable and enable-with-different-new-PIN retain the user and history. Paired staff edits require internet and current owner PIN; failure leaves cached users/books unchanged and offers reload/unlock. PIN login selects the employee by name when several exist. Managers can use stock/products/customer and report tools only in their branch; owner-only staff, billing, settings, void, draw and expense actions remain denied. Attendants see own-shift totals/receipts, can sell/collect deni and cannot edit prices or see profit. A PIN reset/disable refresh locks the affected local session. The cloud-owner account is signed out on employee handover; native manager/attendant sessions are blocked from owner cloud routes.

The shared implementation grants in `src/lib/platform/access.ts` supersede earlier owner-only receive/adjust/product labels for branch managers. Owner-only void/draw/staff/settings/billing/expense rules are unchanged. Targets and expanded staff activity remain Step 35, not part of this lifecycle delivery.

## Step 07 owner branch overview

`/app/shops`: cloud owner account boundary, today in Uganda, all-branch/one-branch selector, total sales/count and cash/MTN/Airtel/new-credit breakdown, per-branch totals including empty branches and open shift count. A successful read shows retrieval time; loading/failure/signed-out/forbidden/empty states have clear next actions and never show invented zero balances. Refresh fetches a new snapshot. Workspace and Shops navigation link here; Branch settings stays available separately. Legacy `/shops` redirects here, without switching the local till. Native employees are denied before cloud panel loading and on the server. Phone-first high contrast uses existing Kan tokens.

Step 07 access freshness: returning to the tab, focusing it, or a native session event clears the displayed snapshot and rechecks the current cloud session. Fetches have a 35-second client deadline and consume error bodies; a failed request shows retry guidance rather than stale totals.

## Step 08 safe second-device entry

Setup → Join existing shop now explains the owner-account connection and links to `/app/workspace`; it no longer asks for a shop code/PIN or runs the partial legacy importer. Workspace → Connect till remains the existing authenticated atomic connection flow. The shop-created screen displays a reference code without advertising it as a pairing credential. Existing books/paired credentials and offline sales are unchanged. See STEP08_DEVICE_ACCEPTANCE.md for the physical drill.

## Step 13 warehouse locations — D63

`/app/warehouse` requires a current branch owner/manager PIN. Add location (1–80 character unique name), select All / Till-unassigned / a local location, search products, and inspect per-SKU quantities, cost-based values and negative/estimated warnings. Empty locations prompt Receive goods. No first-shop fallback, cross-branch switch or transfer-success claim. `/stock/receive` adds Receive into; named locations lock batch tracking on and each queued line shows its location. Batch lists and post-sale allocation notes show storage names. All controls work from cached pages offline. Physical transfers remain Step 14.

## Step 14 owner transfers — D64

Stock → Move opens /stock/transfer. Connect/unlock an owner till and sign in to its matching owner business account. Source/destination branch and location selectors do not change the till binding. Choose an explicit compatible destination SKU per source line, whole quantity, optional note and current owner PIN; Save draft does not reserve stock. Dispatch posts source outflow and displays In transit with immutable cost/expiry slices and warnings. Receive whole shipment posts destination lots; partial/damaged goods must remain in transit. Cancellation requires a reason and, after dispatch, an explicit all-goods-returned checkbox. Terminal states remove unsafe action buttons.

Refresh and paged/state-filtered history show current cloud results; old offline drafts are labelled unposted/review-only. On a lost reply the public draft ID/spec survives this tab's reload, with no stored PIN; retry reuses the ID. Sync pending local books before any posting. Successful actions refresh the bound till using page-memory owner proof; a failed cache refresh reports that the cloud transfer is already posted. Offline transfer actions are refused while the regular cached till keeps working. Warehouse links now point owners to this actual tool rather than claiming transfer availability from the old local draft.

## Step 15 supplier ledger — D65

/app/purchases opens directly into Supplier ledger, the current native branch and a cloud-derived payable total after owner access is checked. Add a supplier with optional phone; search/select an account; edit contact details with revision protection. Record a paper bill or externally funded payment with integer UGX, unique reference, real Uganda calendar date and optional note. Owner confirmation uses a password-style PIN field. Negative-balance payments and reversals are refused. History shows original signed postings, entry/posting dates, references, notes, reversed status and exact reasoned correction actions, with older-page loading.

Branch selection filters cloud supplier books without changing the native till selection or outbox. Legacy rows show owner review guidance and never inflate the payable total. Network/owner errors clear displayed books and show retry/sign-in/unlock guidance. Lost replies expose one saved public request and a same-ID retry after reload; new posting controls stay disabled until recovery. Page copy explains external bookkeeping versus executing payments, stock receipt, expenses, till cash and separate cloud/till backups. Offline supplier posting is refused while offline sales remain available. Resend and seven real shop days remain pending; Step 16 is not active.

## Step 16 purchasing and receipt — D66

/app/purchases/orders is linked from the supplier ledger. It opens into the branch selector and owner confirmation, immutable order entry with explicit supplier/SKU/whole quantities/quotes, search and paginated state-filtered orders. Selected order shows its remaining quantities and quoted total. Each actual receipt line has counted quantity, actual integer unit cost, destination, lot code and optional production/expiry dates. An optional exact existing-bill link avoids duplicate debt. Cancel outstanding goods requires a reason. History preserves each actual receipt and return.

Return original goods selects one delivery, shows its remaining returnable original lots/costs and requires physical-return confirmation, reason and reference. Paid returns produce “Supplier owes you” in /app/purchases; external refund entry settles only that credit. Receipt/return changes refresh the bound native branch only; remote branch selection is read/post scope, never till rebinding. Network failures expose same-ID recovery after reload and preserve confirmed posting separately from refresh errors. Old purchase records remain review-only. Ordinary offline stock receiving and till sales remain available; the online purchasing tool is not an offline queue.

## Step 17 — sale pricing (D67)

Products links to /app/products/pricing: owner-unlocked connected till, owner account, explicit branch, bounded product search, current owner PIN, fixed promotional unit price and inclusive Uganda start/end dates. Confirm the immutable window before publishing; public command ID/intent survives a lost response without PIN/session credentials. Show original published history and pagination. Branch selection never rebinds native books.

Sell defaults to the downloaded eligible promotional price, otherwise list price. Cart shows list/applied price and source. Only the owner sees unit-price and required-reason controls; manual price replaces promotion. Recheck changed cart prices before charging, preserve original snapshots through cost splits. Transactions & orders exposes each sale's pricing audit, including owner reason/rule reference; older lines are explicitly legacy. Cash/credit/void/close remain the existing till flows.

## Step 18 — held orders and invoices (D68)

/app/reserved-orders replaces local status toggles with the owner shared-order workspace: explicit branch, current owner PIN, bounded SKU/customer search, real quantities and references, saved quote revisions, reasoned edit/cancel and resumable selection. Customer-specific invoices preserve original identity/lines/prices/date; they explicitly issue no goods and post no debt. Review current list/promotion or reasoned owner price, FEFO/shortage warnings, balanced split cash/manual MoMo/credit, then confirm all physical goods before connected checkout. The native paired branch and a synced open shift are required; selection never rebinds books. Lost replies expose same-ID reload/retry without saving credentials. Completed orders show the unique ordinary sale, including later void status. Customer collections remain on the existing deni account; no per-invoice paid balance is inferred. Legacy text/deposit rows are read-only. No deposits, partial fulfilment or stock reservation.


## Customer returns

Transactions & orders opens the return form on a synced sale. Choose original line quantities, confirm physical receipt and allocate the returned value across eligible original tenders. Enter current owner PIN and a reason. MoMo requires external confirmation and reference. Credit requires owner review of collections. The current shift close lists cash refunds separately, and Reports separates returns from void corrections.

## Step 20 document delivery

Shop settings configures a raster shop logo and footer note. The till receipt, native sale history and Transactions & orders can print, download or share a receipt. Held orders offers the same tools for an issued unpaid invoice. Device sharing opens the share sheet where available, with copy or download for sending through a chosen app.
