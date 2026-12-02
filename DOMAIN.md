# Domain — How a Ugandan duuka actually works

A builder agent must implement this domain, not a generic “inventory + POS” tutorial.

## Glossary

| Term | Meaning |
|---|---|
| Duuka / duka | The shop |
| Keeper / owner | Person who owns the shop and the money |
| Attendant | Person at the counter (may be the owner) |
| Till | Cash in the box / drawer. Not the same as profit |
| Float | Cash put in the till at the start of a shift |
| Close / closing | End of day (or end of shift): count cash, compare to expected |
| Variance | Counted cash minus expected cash. Short or over |
| Deni | Credit. Customer takes goods now, pays later |
| Fast mover | Item that sells often (sugar, oil, soap, soda) |
| Dead stock | Item that sits |
| Cost / buying price | What the shop paid the wholesaler |
| Selling price | What the customer pays |
| Owner draw | Owner takes shop cash for personal use |
| Restock / receiving | Goods arriving from wholesale into the shop |
| MoMo | Mobile money (MTN or Airtel). Often the owner’s personal number |
| Shift | One attendant session on the till |
| SKU | One sellable item (e.g. “Sugar 1kg”) |
| Unit | How it is sold: pc, kg, litre, packet, dozen, sachet |
| Business | The owner’s account. Can contain many shops |
| Shop / branch | One physical duuka with its own till, stock, deni, and float |
| Okulya | Staff “eating” stock — unrecorded sales or goods walking out |

## A day in the shop (v1 must support this)

### Morning

1. Owner or attendant opens the shop.
2. Puts float in the till (e.g. 50,000 UGX for change).
3. Starts a shift on the phone (PIN).
4. Looks at low-stock items if they are sending someone to wholesale.

### During the day — sell

Typical sale, 8–20 seconds:

1. Customer asks for items (often shouted, mixed basket).
2. Attendant finds items on screen (search or big buttons / photos for fast movers).
3. Sets quantities.
4. Sees total in UGX.
5. Customer pays with **one** of:
   - Cash (maybe needs change)
   - MoMo (customer sends to a number; attendant marks as MoMo)
   - Split (part cash, part MoMo) — **v1 should support split**
   - Deni (known customer; attendant picks customer, sale goes to their balance)
6. Stock for each item drops.
7. Optional: show a simple on-screen receipt. Printing is not required.

**Busy-counter rule:** the happy path is tap-tap-done. No typing a paragraph. No required customer name for cash sales.

### During the day — other events

- **Receive stock:** owner comes from Kikuubo with boxes. Enters what arrived and what it cost. Stock goes up. Buying price may update.
- **Adjust stock:** counted 8 soaps on shelf, system says 11 → record a loss/breakage/theft adjustment with a reason.
- **Owner draw:** owner takes 20,000 for lunch. Till expected cash drops. This is not a sale and not an expense line that should look like “profit disappeared mysteriously”.
- **Expense:** airtime for the shop phone, boda to wholesale, small repairs. Optional in v1; owner draw + stock cost cover a lot. If expenses exist, they are simple: amount, reason, payment method.
- **Collect deni:** customer pays 10,000 toward what they owe. Cash or MoMo. Balance drops. Not a new sale.

### Evening — close

1. System shows expected cash in till (float + cash sales + cash deni collections − cash draws − cash expenses − change already accounted).
2. Attendant counts notes and coins, enters counted amount.
3. System shows variance (short / over / exact).
4. System shows MoMo recorded today (cannot count MoMo from the box; it is a report).
5. Shift ends. Next morning starts with a new float (or leftover cash becomes tomorrow’s float — owner chooses).

If closing is skipped, the system still has the sales. Closing is how leakage becomes visible.

## Credit (deni) rules

Deni is how many dukas keep customers. It is also how they go broke.

v1 rules:

- A customer is a **name + optional phone**. Phone is strongly encouraged.
- Cash sales do **not** require a customer.
- Credit sales **require** a customer.
- Each customer has a running **balance** (integer UGX they owe the shop).
- A credit sale increases balance. A collection decreases it.
- Owner can see: who owes most, who has not paid in N days.
- v1 does **not** need interest, instalment plans, or SMS reminders (reminders are a later channel).
- v1 does **not** need a hard credit limit, but a simple “this person already owes X” warning on credit sale is good.

Do not model deni as a separate app. It is a payment type and a customer ledger.

## Stock rules

- Stock is **quantity on hand** per SKU, in the SKU’s unit.
- Selling reduces stock. Receiving increases it. Adjustments can go either way.
- **Allow negative stock in v1?** Yes, with a warning. Real dukas sell items they forgot to receive into the system. Blocking the sale trains them to abandon the app.
- Buying price is stored per SKU (last cost). Optional later: cost per batch. v1 last-cost is enough to estimate profit.
- Selling price is stored per SKU. Attendant may override price on a sale (some dukas bargain; some never do). Log the override.
- No warehouse vs shop split in v1. One shop, one stock number.
- Expiry dates are **not** v1 (needed later for milk, bread, pharmacy).

### Units

Use a small fixed list:

- `pc` (piece)
- `kg`
- `g`
- `l` (litre)
- `ml`
- `m` (metre; D58 catalogue scope)
- `packet`
- `dozen`
- `sachet`

Do not allow free-typed units in v1. Conversion (sell 500g from a 1kg bag) is **not** v1. Each sellable pack is its own SKU (`Sugar 1kg`, `Sugar 500g`).

## Money rules

- Currency: **UGX**
- Storage: **integer shillings** (50,000 not 50000.00)
- Display: `UGX 50,000` with thousands separators
- Never use JavaScript floating point for money
- Payment methods in v1: `cash`, `mtn_momo`, `airtel_money`, `credit`
- A sale may have **multiple tenders** (split pay) that sum to the total
- Change given is only for cash. Record `amount_tendered` and `change` on cash tenders
- MoMo in v1 is **manual confirmation** (attendant marks it received). No MTN Collection API required for v1. The number to send to can be shown on screen (shop MoMo number in settings)

## Roles

| Role | Can do |
|---|---|
| Attendant | Bound to **one shop**. Open shift, sell, collect deni, view own shift totals. Cannot change buying prices, cannot see full profit, cannot delete sales, cannot see other shops |
| Manager | Bound to one shop. Sell/collect and manage stock, products, customer contacts and branch reports under the existing platform grants. Close own shifts. Cannot administer staff, change billing/settings, draw cash, enter expenses or void sales. |
| Owner | Business-level. Everything attendants can **in any shop they pick**, plus products, prices, receiving, adjustments, draws, expenses, all reports, user PINs, close any shift, void a sale, add shops |

v1: one **business**, many **shops**, many users. Each user has a PIN (4–6 digits). A till device is paired to exactly one shop.

## Many shops (v1 rules)

Ugandan owners grow by opening another lock-up, not by adding lanes. The owner is then away. That is why leakage explodes at shop 2.

- Each shop has its own stock, float, shifts, sales, deni customers, MoMo number
- Creating shop 2 **copies** product names/prices from a chosen shop; quantities start at 0 until receive
- **No stock transfer** between shops in v1 (write a receive at B and an adjust at A if they move a crate by boda)
- Customers are per shop
- Owner home screen: today’s total per shop + grand total, then tap into one shop
- Attendant UI never offers a shop switcher

Do not implement many shops until the single-shop till (phases 1–5) and sync (phase 6) work. See `LOCKED_PLAN.md`.

Voiding a sale: owner-only, reason required, stock returns, deni reversed if it was credit. Do not silently delete.

## Core entities (logical)

These names should appear in code and docs. Do not invent parallel names.

```
Business
  id, name, created_at

Shop
  id, business_id, name, shop_code, momo_number, currency=UGX, active

User
  id, business_id, shop_id (null for owner), name, role (owner|manager|attendant), pin_hash, active

Device
  id, shop_id, token_hash, label, last_seen_at

Product
  id, shop_id, name, unit, sku_code (optional),
  selling_price, buying_price, stock_qty,
  is_fast_mover, photo_url (optional), active

Customer
  id, shop_id, name, phone (optional), notes, balance

Shift
  id, shop_id, user_id, opened_at, closed_at,
  opening_float, counted_cash, expected_cash, variance, status (open|closed)

Sale
  id, shop_id, shift_id, user_id, customer_id (nullable),
  created_at, status (completed|voided), void_reason,
  total, note

SaleLine
  id, sale_id, product_id, qty, unit_price, line_total,
  buying_price_snapshot (for profit later)

Tender
  id, sale_id, method (cash|mtn_momo|airtel_money|credit),
  amount, amount_tendered, change

StockMovement
  id, shop_id, product_id, type (sale|receive|adjust|void),
  qty_delta, reason, user_id, created_at, ref_id

Receive
  id, shop_id, user_id, created_at, supplier_name (optional text),
  note

ReceiveLine
  id, receive_id, product_id, qty, unit_cost

DeniLedger
  id, shop_id, customer_id, type (sale_credit|collection|void),
  amount, sale_id (optional), user_id, created_at, note
  # customer.balance is the sum of this ledger (or maintained in sync)

CashMovement
  id, shop_id, shift_id, type (draw|expense|collection_cash|…),
  amount, reason, user_id, created_at
```

Keep `business_id` + `shop_id` on records from day one even while Phase 1 seeds a single demo shop. Many-shop UI is Phase 7, not Phase 1.

## Reports v1 (only these)

1. **Today** — sales total, by payment method, number of sales
2. **Till close** — expected vs counted
3. **Stock** — quantity, low stock (below a simple reorder level, default 5)
4. **Deni** — list of customers with balance > 0
5. **Profit estimate** — sum of (unit_price − buying_price_snapshot) × qty for completed sales, minus expenses. Label it **estimate**, because last-cost is not true weighted average.

No charts required in v1. Tables and big numbers.

## What “automate workflows” means here

Automation is **not** AI. It is:

- Stock falling when you sell (no double entry in a book)
- Deni balance updating when you sell on credit or collect
- Expected till cash computed for you at close
- Low stock list instead of walking the shelves
- One PIN-separated log so the owner can see who sold what

If a workflow still needs a second notebook, v1 has failed.

## Explicitly out of domain v1

- Multiple shops / transfers between shops
- Supplier accounts payable (we record receive cost, we do not run a full AP ledger)
- Employee salaries
- Manufacturing / recipes
- E-commerce
- Customer loyalty points
- Barcode as the only way to sell (search + fast-mover grid is enough; barcode optional later)

## Step 06 PIN lifecycle and server authorization

Managers and attendants are native branch-bound PIN users, not email accounts. The owner alone creates/edits/disables/resets them. A paired till changes staff online through `/api/till/staff`, with current owner PIN, an exact active-employee quota and an optimistic server revision. Enable requires a different new PIN; owner records cannot be demoted/disabled through staff management. Staff creation retries reuse an ID. Standalone local users keep working offline with the same owner-only checks and real shop/business IDs.

Offline users choose their name before entering 4–6 digits, avoiding ambiguous PIN prefixes. PINs stay only in page memory for network proof; reload requires unlocking before upload. No raw PIN belongs in browser storage, backup, outbox, audit or responses. Device tokens authorize scoped book replication on a trusted till, including cached PIN verifiers; they do not alone authorize writes. Every push verifies an active, correct-branch actor’s current PIN and role in the committing transaction. Persistent failed attempts lock that device for thirty seconds after five denials. Employees cannot forge owner attribution, mutate another user’s sale/shift, or disguise a stock adjustment/credit entry as an unbalanced sale. Existing money and negative-stock rules remain unchanged.

Remote disable/reset is immediate for server writes and local only after refresh; offline tills retain their cached access until then. Rejected pending work is kept for owner review, never discarded. Owners may close a disabled worker’s shift. Employee PIN login signs out lingering cloud-owner sessions online (or on reconnection); manager/attendant native sessions cannot open owner cloud billing/workspace screens. Explicit owner email sign-in clears the native PIN session and never unlocks till books by itself.

Step 06 compatibility: owner-only staff management lists older non-owner email logins and can disable them, revoking sessions and freeing their quota slot; owner accounts are protected. Paired access rows always refresh from the authoritative server even if an older client queued a differing user edit. That old intent stays in the outbox without acknowledgement, rather than reviving access. Switching users in another tab discards the old in-memory proof and refreshes native till views.

## Step 07 owner cloud branch overview

The owner email session reads today's per-branch and combined completed-sale totals in `/app/shops`. Only active branches of that account's business are selectable; managers/attendants cannot view this business-wide screen. Uganda business days start at 00:00 Africa/Kampala (UTC+3); the next midnight is excluded. Voided sales are excluded, split tenders count one sale, cash/MTN/Airtel/credit totals reconcile to sale revenue. These are recorded sale payments, not expected cash, account balances, outstanding deni or proof of provider settlement. Empty branches show zero only after a successful cloud query.

Selecting a cloud branch never changes a native session, paired device token, outbox, stock or any IndexedDB books. `/shops` routes to the cloud overview instead of rebinding the till. The existing local dashboard/reports remain selected-till tools. Offline unsent sales are excluded until uploaded; the overview displays its Uganda business day and retrieval time and requires Refresh for newer totals. No automatic all-branch book replication is introduced.

Step 07 access freshness: returning to the tab, focusing it, or a native session event clears the displayed snapshot and rechecks the current cloud session. Fetches have a 35-second client deadline and consume error bodies; a failed request shows retry guidance rather than stale totals.

## Step 08 device-issuance safeguard

An offline cached PIN verifier or device token must not serve as proof of business ownership for issuing another device or rotating pairing codes. The legacy join/rotation shortcuts are retired. Additional cloud tills use the existing owner account session plus owner PIN and atomic branch installer. Attendant daily unlock remains PIN-only/offline; no employee email requirement is introduced. Existing standalone books and device credentials remain usable, but migration of an old branch without an owner account must be explicit rather than bypassing account authorization.

## Step 12 batch ledger — D61–62 (supersedes v1 last-cost-only for tracked lots)

A tracked receipt creates immutable lot metadata (code, optional production/expiry calendar dates, receipt reference and integer unit cost) plus a positive stock movement in the same transaction. Quantity is a projection of stock movements; legacy unlinked batch rows remain for review and never fabricate receipts. Tracked SKUs keep receiving separate lots, including undated lots. Tracking cannot be disabled after enabling it.

Allocate positive on-hand lots by earliest non-expired expiry, then undated, breaking ties by receipt time/ID. Dates use the Uganda calendar and include the expiry day. Expired stock remains visible and requires a reasoned count/disposal adjustment; do not sell expired goods. A shortage never blocks sale completion: record an unallocated slice with captured SKU last-cost estimate. Existing unallocated/legacy stock remains explicit. Concurrent offline clients may make a lot negative; preserve both sales and warn after convergence.

Split sale lines by allocated lot/cost so UGX remains integer and known lot costs are exact. Do not round a weighted per-unit cost or reprice old lines after another receipt. Owner void reverses the original line/lot/cost slices and credit, even when the lot later expires. Batch counts use reasoned adjustment movements; no silent quantity edits or deletes. Product stock equals the entire stock ledger; lot totals plus the unallocated balance reconcile to that same total. Cash/deni/close rules are unchanged. Expiry metadata does not certify food/medicine safety or replace specialist/legal requirements in later verticals.

## Step 13 locations — D63

Locations belong to one shop. New receipts into a named location use immutable batch links even if no expiry is supplied. A batch's location cannot be edited into another store. Existing unlinked movements remain in Till / unassigned; old Product warehouse metadata or unlinked batch quantities never create stock. The location of each movement follows its original linked batch, so sale/void/count/replay preserve both location and cost. The till keeps shop-wide valid-expiry FEFO and displays each allocated batch/location after a sale. A report filter never changes stock, the selected till branch, or the device binding. Physical transfers remain Step 14.

Location balances are per SKU/unit, derived in a consistent read from stock movements. Named and counter batch values use immutable unit costs. Unlinked stock uses current SKU last cost and is labelled an estimate. Expired/negative balances stay visible and included; they are not silently zeroed. Summing location quantities for a SKU equals its movement total; summing values equals the shop's location valuation. Do not sum kg and pieces into a single quantity. Integer overflow or broken references produce review guidance, never fabricated totals. Owner/manager PIN users can manage this branch's locations; attendants cannot read cost reports or create locations. An inactive location retains its history but cannot receive a new lot.

## Step 14 stock transfers — D64

Transfers are owner-only, online-authoritative shipments within one business. Both owner account session and current native owner PIN are checked in the committing serializable transaction. This does not require attendants to use email, and network failures never block ordinary till sales. The current till must sync its pending books first; cloud stock cannot include unsent activity on other offline tills. Negative stock remains allowed with explicit warnings.

A draft reserves/posts nothing. Dispatch captures valid-expiry FEFO slices from the chosen source location (then explicit unallocated shortfall), costs, uncertainty and dates; removes exactly those source quantities; and stores an auditable in-transit manifest. Full receipt creates mapped destination lots and positive receipt movements using the captured costs and original dates. Source/destination SKU units, brand and variant must match with matching name or code; source and target IDs are explicit, no conversion or silent product creation. Selling prices never change. Cross-branch receipt updates the target SKU last buying price; same-branch relocation preserves it so unrelated unallocated stock is not revalued by moving a lot.

Cancellation before dispatch posts no stock. After dispatch it requires a reason and the owner's confirmation that every item physically returned; it restores the exact source lot/unallocated slices at their original costs, even if expiry has since passed. Receipt and return are mutually exclusive terminal states; no partial/damaged receipt is available. Leave incomplete/damaged shipments in transit for review rather than claiming a full receipt. A completed transfer cannot be cancelled; returns after receipt belong to the later returns workflow.

Named source shortages remain Till / unassigned rather than inventing a source lot. Incoming unallocated cost is flagged estimated and expiry remains unknown; those flags persist through later transfers, snapshots and backups. Expired source lots are excluded from allocation, and dates never certify goods as safe. Counter and named-location balances plus in-transit slices conserve quantities per SKU/unit; exact known-lot costs are conserved. Estimates may revalue on a later cross-branch receipt that changes last cost, and are never advertised as exact asset value.

Only the transfer service creates xfer-prefixed records and transfer_out/transfer_return events. Ordinary sync cannot forge them. V3 restored synced transfer rows are not re-queued. Old local transfer drafts were never uploaded/applied and remain review-only; keep a backup before creating replacements. A cloud transfer is recoverable from the owner account; local branch books recover through existing snapshots/backup. Filtering branches in the transfer tool never rebinds the till.

## Step 15 supplier ledger — D65

Supplier accounts are branch-scoped online books. Owner account session and a current native owner PIN authorize writes; attendants/managers cannot operate the ledger. Suppliers have a normalized branch-reserved name and optional phone; contact edits use a revision guard and audit history. Existing local/cloud supplier or purchase rows remain legacy for owner review, excluded from the new ledger. They are never automatically converted, posted as debt, received into stock or deleted.

Record an actual supplier bill as a positive integer-UGX entry with its reference and real calendar date. The owner explicitly selected external payments only: record money already paid outside the till as a negative entry. No payment is executed, provider settlement claimed, cash drawer/MoMo balance changed, expense created or stock received. Goods receipt and till-funded purchasing remain Step 16. References are unique per supplier and entry kind, including reversed originals. Corrected replacements need their own traceable reference.

Balance is the sum of immutable entries, not an editable Supplier.balance projection. Individual amounts and per-supplier balances stay within PostgreSQL integer range; totals must remain safe integers. Payments cannot exceed current debt; supplier advances/credits are outside this step. Owner corrections require a reason and add the exact opposite of the original bill/payment, linked once to that entry. Reversals cannot themselves be reversed. If reversing a bill would create a negative balance, reverse the related recorded payments first. No silent edits/deletes of money history. Posting order remains auditable even when a real bill/payment date is earlier than the posting date.

Online availability is required for supplier posting; a failed fetch never blocks ordinary offline till sales. The owner may inspect another authorized branch without rebinding the till or moving local books. A lost response must be retried with the same saved public command ID; PINs remain in page memory. Fresh authenticated browsers recover committed supplier history from the cloud. Supplier cloud books are separate from the till JSON backup, and this distinction is shown before posting.

## Step 16 purchasing and receipt — D66

Purchasing is an online owner workflow using the current owner account and native owner PIN. A purchase order captures one managed supplier, branch, reference, SKU/unit/name, ordered whole quantities and quoted integer unit costs. It reserves no stock, creates no debt and executes no payment. Quotes remain immutable; actual delivery costs can differ and are captured with each lot. Partial receipts may not exceed the original order's remaining gross quantities. Returns do not reopen the order: replacement goods need a new order. Cancelling an unreceived remainder needs a reason and preserves all already received stock, debt and history.

Each counted delivery posts original-cost/production/expiry/location lots, positive stock movements, supplier debt, receipt history and audit in one serializable transaction. Free goods create stock/history without a zero-value financial entry. An exact unreversed manual bill already in Step 15 can be linked once if its supplier/branch/reference/value match the whole delivery; it is not posted a second time. Otherwise the delivery creates its own supplier receipt bill; duplicate manual/receipt references are refused. A bill linked to goods cannot be reversed independently of the original goods-return workflow. Do not receive the same delivery again through the ordinary stock-only receive screen.

Returns require physical-return confirmation and a reason, reference and original delivery. Partial returns reverse only the original lot, quantity and exact unit cost, never the current buying price. Cumulative returns cannot exceed that original delivery's quantities. Negative stock remains visible with a warning if other activity already used that lot; a shortage still never blocks a till sale. Returns preserve all original receipts and do not reprice sale history. A cancelled remainder can still have its received goods returned.

The owner explicitly selected external payments/refunds only and supplier credit after paid returns. A negative account balance means the supplier owes the business; gross positive payables and credit are shown separately. External refunds are recorded as positive ledger entries up to the outstanding credit, and can be corrected by an exact reasoned reversal. New bills/receipts can consume existing credit. Ordinary supplier payments still cannot exceed positive debt; arbitrary advances remain outside this step. No purchase, return, payment or refund sends money, changes till cash/MoMo/deni/expenses or certifies provider settlement. Native stock is refreshed only for the already bound branch, never rebound to a selected cloud branch.

## Step 17 pricing policy — D67

Owner-only unit-price overrides require a reason and replace any promotion; attendants and managers use list price or the owner-published per-product promotion. Promotions use positive integer UGX below the captured list price, inclusive Uganda calendar dates, one immutable scheduled/current window per SKU and no stacking. A later window may replace an ended one; original rules remain in the cloud audit for late offline sales. Setup requires connected owner account/current owner PIN; cached rules apply offline. No basket percentages/coupons; the existing tender rule still requires a positive paid basket. Preserve original list/applied/rule/reason snapshots through batch splits, sync, backup, credit, void and close. Late offline catalogue prices require authorized historical evidence or owner review, never silent acknowledgement. This supersedes the earlier attendant-bargaining sentence.

## Step 18 held orders and unpaid order invoices — D68

Holds and issued unpaid order invoices reserve no stock, record no deposits and post no sale, tender or deni. They are shared connected owner workflows; ordinary till sales remain available offline. A held basket may be edited with revision/audit, resumed for current-price review, invoiced for a named registered customer, or cancelled with a reason. Issued invoice snapshots are immutable quotes: edit by cancellation/new order, never rewriting an issued document. Cash holds/checkouts may be walk-in. Credit needs a valid branch customer.

Final checkout requires the correct paired branch, synced open shift, current owner account/PIN and explicit review of current Step 17 prices/promotions or reasoned owner overrides. One serializable transaction posts a single linked ordinary sale, original FEFO cost/stock slices, tenders and customer deni, and completes the hold. Competing checkout/cancel/edit attempts cannot complete it twice. A failed reply retries the same public command without PIN/token storage. A completed hold stays closed even if the owner later voids its original sale; replacement goods need a new order.

An unpaid order invoice is a quote for goods not yet issued, not existing customer debt. After credit fulfilment the ordinary customer deni ledger governs collections. No per-invoice collection allocation or automatic paid claim is invented. Legacy text-only orders/deposits remain review-only, never silently received as money or converted to stock. Held metadata/invoice history recovers from owner cloud access; completed sale books and origin reference recover with native snapshots/backup.


## Customer returns and refunds (D69)

A return requires the owner to confirm physical receipt and give a reason. Partial and full returns use original quantities, prices, batches and costs. Cumulative refund allocations are capped by original applied tenders. Cash refunds reduce the current open shift, with the original shift history preserved. Manual MoMo requires a confirmed external payout and a reference. Owner review of customer collections determines how much original credit remains unpaid. Deni reductions are capped by the current customer balance and remaining original credit. Reimbursement of reviewed collected credit in cash shares the original credit cap. Once returned, the remaining quantity must use the return flow. The existing void is a correction of the original entry.
