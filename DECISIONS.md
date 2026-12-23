# Decisions

Anything agreed in chat must land here. The builder agent reads this file first after the README.

Status key: `OPEN` | `LOCKED`

---

## Locked

| ID | Decision | Status | Date | Notes |
|---|---|---|---|---|
| D40 | Product re-scoped from Duuka-only till to **Kan** platform; offline till core reused | LOCKED | 2026-11-24 | Supersedes the Duuka-only scope; see `KAN_SCOPE.md` |
| D41 | First market **Uganda**, currency **UGX integer only**; no FX/multi-currency in first release | LOCKED | 2026-11-24 | Inherited money rules remain absolute |
| D42 | First shippable release = **public marketing site + honest dashboard shell** | LOCKED | 2026-11-24 | Commerce engine follows in R2+; no fake data in shell |
| D43 | Banking, crypto and AI are **partner-or-defer, never fake** | LOCKED | 2026-11-24 | No simulated balances, no unguarded AI |
| D44 | Public brand name is **Kan** | LOCKED | 2026-11-24 | Folder name unchanged |
| D45 | No owned domain yet; use Vercel Hobby `*.vercel.app` via `NEXT_PUBLIC_SITE_URL` | LOCKED | 2026-11-24 | Attach real domain later without code changes |
| D46 | Konna is a **structural reference only** — no copied copy, branding, testimonials, numbers or legal text | LOCKED | 2026-11-24 | Feature-state labels: Available now / Coming soon / With partner |
| D47 | `KAN_SCOPE.md` is authoritative for scope; this file is authoritative for decisions | LOCKED | 2026-11-24 | Conflicts in older docs resolved in favour of these two |
| D48 | Pixel-close Konna layout, navigation, and tool-flow parity; zero copied text, images, icons, logos, testimonials, or metrics | LOCKED | 2026-11-25 | Demos labeled `"Demo"` with realistic UGX figures; amends D46 |
| D49 | Provision a new **Neon PostgreSQL** database via Vercel Marketplace (`neon-blue-clock`) for cloud accounts, multi-device sync, and live storefront orders | LOCKED | 2026-11-25 | Switched from Supabase due to active free-project limit; auto-connected to `kan-sme` |
| D50 | Legal entity **Pwata Inc** ("Kan is a product of Pwata Inc"); address Block 5D, Entebbe Kiwafu, Uganda; phone/WhatsApp `0791149592` (`+256 791 149 592`); email `ubombo256@gmail.com`; Konna subscription & hardware prices converted to integer UGX | LOCKED | 2026-11-25 | Rates referenced: `1 USD ≈ 4,240 UGX`, `1 NGN ≈ 3.05 UGX` |
| D51 | Audit remediation of existing code is the current authorized work: security, transactional sync, money/stock, access controls, backup coverage, honest feature states and verification. This supersedes R1-only editing restrictions for these fixes; it does not unlock a new feature release. | LOCKED | 2026-11-26 | User explicitly requested all audit findings fixed. Online ordering remains Coming soon; no fabricated success. Live deployment and two-device field sign-off remain separate verification. |
| D52 | Full Konna tool coverage remains the product target. The 12-tool grocery MVP grouping is an interim readiness assessment only and must not reduce the agreed parity scope. Every reference capability must be mapped to implementation and end-to-end acceptance evidence. | LOCKED | 2026-11-26 | Owner reiterated all Konna tools must be built. Preserve Uganda/UGX/offline rules; banking and crypto require licensed partners, AI a real configured provider; no simulated completion. |
| D53 | Adopt the sequential completion plan in IMPLEMENTATION_PLAN.md: full Konna parity, exactly one active step/substep, end-to-end acceptance before advancing, commit/push main and verify deployment after each delivery. | LOCKED | 2026-11-26 | Owner requested a goal-led step-by-step plan with no multiple builds. Step 01 feature inventory is next; this turn is planning only. Existing stack/domain/partner safeguards remain. |
| D54 | Accept Step 01 as a documented baseline using verified public evidence and saved research; defer authenticated dashboard/tutorial gaps without claiming them verified. Proceed to Step 02 deployment verification. | LOCKED | 2026-11-26 | Owner approved this revision with “go” after repeated Edge failures. Full parity remains required; expand individual capability IDs before each feature build and revisit all unknowns before K56 sign-off. Existing Uganda/UGX/partner exclusions remain locked. |
| D55 | Use Resend for Step 04 owner account recovery. Configure server-only RESEND_API_KEY and a verified EMAIL_FROM; keep public responses generic, token use atomic and expiry/session revocation enforced. | LOCKED | 2026-11-26 | Owner selected Resend. No credentials or controlled test inbox supplied yet; live email receipt remains required before Step 04 sign-off. No other notification/channel release is unlocked. |
| D56 | Defer Step 04 live Resend setup/receipt verification and proceed to Step 05 branch-to-till connection. | LOCKED | 2026-11-28 | Owner explicitly requested working on other things and finishing Resend later. Step 04 stays incomplete; all other sequential gates and safeguards remain. |
| D57 | Step 09 backup/restore recovery is authorized independently of the seven shop days. Keep real field days pending until performed; do not treat automated drills as field acceptance or advance to Step 10 without owner direction. | LOCKED | 2026-11-30 | Owner explicitly requested recovery implementation, all checks, commit and push to main. |
| D75 | Authorize Step 29 reviews and customer feedback ahead of Steps 21–24. | LOCKED | 2026-12-07 | The checkout receipt gives the buyer a private feedback link distinct from merchant-shareable tracking. One delivered order with a completed sale allows one rating and optional comment. Feedback starts private. Anonymous publication needs buyer consent and owner moderation. A buyer can withdraw the feedback, which removes its rating and text. |
| D76 | Authorize Step 30 social selling via shareable buyer links ahead of Steps 21–24. | LOCKED | 2026-12-07 | Public catalogue and product links open the same checkout and record the link type in the branch inbox. Attribution is informational. Provider-specific integrations require separate approval. MoMo, Resend and the seven real shop days remain pending. |
| D77 | Authorize the WooCommerce connector as the first Step 31 provider. | LOCKED | 2026-12-07 | Start with one connected branch and explicitly mapped simple products. The owner can publish product names and regular prices in UGX, import externally fulfilled orders for review, and retry each sync. WooCommerce owns its inventory, payments and fulfilment. Steps 21–24, Resend and the seven real shop days remain pending. |
| D78 | Authorize Step 32 merchant discovery ahead of Steps 21–24. | LOCKED | 2026-12-07 | Directory listing is opt-in per branch. Only an active branch with an online storefront and an explicit listing appears. The public directory shows the public storefront name, category, town and storefront link. The owner can remove the listing independently. |
| D74 | Authorize Step 28 storefront customisation ahead of Steps 21–24. | LOCKED | 2026-12-07 | Owners publish a public name, description, raster logo, accent and custom link on the Kan deployment domain. Earlier links stay bound to the same branch and use the same checkout identity. Withdrawal disables every link. An owned domain, verified DNS and HTTPS configuration are required before activating a custom domain. |
| D73 | Authorize Step 27 order fulfilment and delivery tracking ahead of Steps 21–24. | LOCKED | 2026-12-07 | Owner confirmation reserves online availability and selects eligible FEFO lots. Offline till sales can still proceed. Verify reserved goods before dispatch and settlement. Post one ordinary cash sale at the agreed prices, including the delivery fee, only after handover and exact cash received into the owner's synced open branch till. Online cancellations release stock and post no cash. Dispatched orders require the full shipment back before cancellation. Tracking uses a private link shared by the buyer or owner. |
| D72 | Authorize Step 26 storefront checkout and order inbox ahead of Steps 21–24. | LOCKED | 2026-12-06 | Buyer sends an unpaid request with a Uganda mobile number and an existing delivery band. Server verifies selected products, current list prices and requested quantities against synced eligible stock. Requests do not reserve inventory or post books. The merchant confirms availability and delivery by phone. Retrying the same request in the cart returns the original reference. Fulfilment is Step 27. Resend and the seven real shop days remain pending. |
| D71 | Authorize Step 25 public storefront catalogue before Steps 21–24. | LOCKED | 2026-12-06 | An owner selects products for a paired branch and may take the link offline. Show current synced UGX list prices and eligible stock only. Expiry-tracked items require dated, non-expired, reconciled lots. Checkout remains Step 26. MoMo, Resend and seven real shop days remain pending. |
| D70 | Authorize Step 20 receipt and invoice delivery. | LOCKED | 2026-12-02 | Persist branch logo and footer note. Use source sale and issued invoice snapshots, optional customer details, isolated browser print, downloadable files and user-initiated device sharing or copying. Invoice sharing does not post books. Resend and seven field days remain pending. |
| D69 | Authorize Step 19 returns and refunds only. | LOCKED | 2026-12-02 | Owner approved cash refunds through the current open till, manual MoMo recorded after external payout confirmation, and owner review of collections before reducing unpaid deni. Returns link to original lines and tender caps. Return confirmed stock at original batch cost. Post atomically with stable retry identity. Preserve the original sale and close. Automated gateway refunds follow Step 23. Keep Resend and seven field days pending. |
| D68 | Authorize Step 18 held orders and invoices only; keep Resend and seven real shop days pending. | LOCKED | 2026-12-02 | Owner explicitly selects no stock reservation, no advance deposits and current-price/promotion review at checkout. Holding/issuing an unpaid order invoice creates no stock, tender, deni or sale. Connected owner account/current owner PIN governs shared metadata and final checkout so competing devices cannot complete one order twice; ordinary offline till sales remain independent. Use real SKUs and optional customer for cash holds; issued invoices require a customer, and credit always requires one. Checkout posts one ordinary linked sale atomically through the existing validated ledger contract, including FEFO, pricing snapshots, cash/credit/close and original void. Customer deni collections remain customer-level; do not infer individual credit-invoice settlement. K18.01 scoped hold/edit/resume/cancel; .02 immutable unpaid invoice snapshot; .03 current price review; .04 serializable exactly-once checkout; .05 role/tenant/replay/legacy/sync/backup/recovery guards; .06 browser/Neon/deployed acceptance. Preserve legacy local text/deposit rows for review; never auto-post them. Step 19 is not authorized. |
| D67 | Authorize Step 17 sale pricing controls only; keep Resend and seven real shop days pending. | LOCKED | 2026-12-01 | Owner requests checks/commit/push main and explicitly selects owner-only manual unit-price overrides with required reason, plus owner-created per-product promotional unit prices with inclusive Uganda start/end dates, applicable by attendants offline. No stacking: manual override replaces the promotional price. Promotions are published online by owner account/current PIN, cached on native products, immutable for their declared window, one scheduled/current promotion per product; replace only with a later non-overlapping window. Fixed positive integer UGX prices below the captured list price; no basket percentages or coupons; zero-price owner lines remain allowed within a paid basket. Catalogue price, applied price, source/rule and override reason are immutable sale-line snapshots. Older pending sales remain preserved if pricing requires owner review. K17.01 policy/integer math; .02 scoped publication/history; .03 offline till controls; .04 sync/permission/legacy/replay guards; .05 backup/void/deni/close; .06 browser/Neon/deployed acceptance. D67 supersedes older attendant bargaining text; Step 18 is not authorized. |
| D66 | Authorize Step 16 purchasing and goods receipt only; keep Resend and seven real shop days pending. | LOCKED | 2026-12-01 | Owner explicitly requests checks/commit/push main, and selects external payments/refunds only plus supplier credit owed after paid returns. K16.01 immutable order and cancellation of unreceived remainder; .02 partial receipt, original lots/location/cost and payable in one transaction; .03 partial original-lot returns and supplier credit; .04 external refunds, linked existing bills and duplicate-safe history; .05 owner/session/PIN/tenant/replay/concurrency/sync/backup guards; .06 browser/Neon/deployed acceptance. No till cash/expense/provider settlement effects; no Step 17. Returns never reopen ordered quantities; replacements need a new order. Negative stock remains explicit, not a sale blocker. |
| D65 | Authorize Step 15 supplier ledger only; preserve Resend and seven real shop days as pending. | LOCKED | 2026-12-01 | Owner explicitly requested implementation, all checks, commit and push main. K15.01 owner/branch-scoped supplier register; .02 immutable bill entries; .03 recorded payments; .04 reasoned exact reversals and balances; .05 session/PIN/tenant/concurrency/replay/history/recovery guards; .06 browser/database/deployed acceptance. Step 16 purchasing/goods receipt is not authorized. Owner explicitly selected external payments only for Step 15: manually record external payments only, never execute payments or change till cash, MoMo, expenses or stock. No supplier advances/overpayment: reverse payments first if reversing a bill would make debt negative. Till-funded purchasing remains Step 16. |
| D64 | Authorize Step 14 stock transfers only. Whole-shipment receipt; dispatched cancellation requires explicit confirmation that every item returned to source. | LOCKED | 2026-12-01 | Owner advanced with next and explicitly selected this receipt/cancellation policy. Transfers are online-authoritative under owner account + current owner PIN; offline till sales remain independent. Support same-business branches and distinct locations within a branch, explicit compatible SKU mapping, immutable cost/expiry snapshots, source dispatch/in-transit/destination receipt or original-source return, serializable retry safety and audit. No partial/damaged receipt: leave in transit for review. Unallocated source quantities retain estimated cost/unknown expiry, never invented batch provenance. Legacy local transfer drafts stay unposted/read-only. Step 15 is not authorized; seven real shop days and Resend stay pending. |
| D63 | Authorize Step 13 warehouse locations only, preserving Step 12 shop-wide FEFO and all offline safeguards. | LOCKED | 2026-11-30 | Owner replied next after the explicit Step 13 scope/commit/push question and explicitly selected shop-wide allocation with per-batch location display. K13.01 scoped location register; .02 receipt location through immutable batch links; .03 movement-derived SKU balances/valuation; .04 role/tenant/replay/backup guards; .05 browser/database/deployed acceptance. Till/unassigned holds unlinked movements; valuation there uses current SKU last cost and is labelled estimate. Tracked lot value uses its immutable cost, including negative/expired balances. No summed quantities across mixed units. Selecting a location filters reporting only; no device rebinding or physical transfer. Step 14 not authorized. Seven real shop days and Resend remain pending. |
| D61 | Proceed with Step 12 batch/expiry stock accounting; seven real shop days remain deferred and unverified. | LOCKED | 2026-11-30 | Owner's latest “go to step 12” supersedes the D60 sequencing gate only. K09.06 stays 0 verified; Resend stays deferred. Build Step 12 only, verify then commit/push main; no Step 13. |
| D62 | Step 12 batch policy: earliest non-expired expiry first, undated batches afterward; Uganda calendar dates include the expiry day. | LOCKED | 2026-11-30 | Owner delegated the best option after the explicit alternatives. Exclude expired batches from automatic allocation and warn; never block a shortage sale: retain an unallocated stock/cost slice. Same-expiry/undated ties use receipt time then ID. Preserve exact integer batch costs by splitting sale lines by batch/cost; shortfall uses the captured SKU last-cost estimate. Voids reverse original lot allocations, not a fresh allocation. Derive all quantities from the shared stock ledger; concurrent offline overselling remains allowed. Legacy unlinked batch rows are labelled for review, never fabricated as receipt movements. No claim that expiry dates certify food/medicine safety. |
| D60 | Complete and reconcile seven real shop trading days before Step 12. | LOCKED | 2026-11-30 | Owner restores K09.06 as the active gate after Step 11 deployed at aa53c92. No Step 12 work until all seven dated trading records are evidenced, discrepancies resolved and owner/keeper sign-off recorded. Automated fixtures cannot count as shop days. Real shop/branch, keeper and start date or existing trading dates are required. Resend stays deferred. |
| D59 | Owner authorizes Step 11 bulk CSV/Excel and branch catalogue import, one step only. | LOCKED | 2026-11-30 | Strict whole-file validation, explicit duplicate skip (no update), bounded 100-row batches, integer opening movements, owner-only import/copy. Excel .xlsx values only, no macros/formulas; text codes preserve leading zeros. Cloud copy requires owner session and PIN, same business, serializable quota checks, preview fingerprint and repeat-safe IDs; destination stock starts at zero. Local-only branches use atomic books/outbox. Step 12, seven field days and Resend remain pending. |
| D58 | Owner authorizes Step 10 full catalogue while seven real shop days remain pending. Deliver create/edit/archive/reactivate, fixed units (including metre from KAN_SCOPE), brands, independent variant SKUs, bounded offline images and optional barcode/QR-SKU lookup. | LOCKED | 2026-11-30 | Variants follow DOMAIN: separate SKU/stock/price, no unit conversion. Additive variant reference/label and private photo-data fields. Snapshots expose small photo references, authenticated per-image reads populate bounded offline caches, and backups flag images not yet cached. HTTPS image URLs remain optional. Keyboard/scanner QR input resolves a SKU; camera/physical reader sign-off remains the hardware step. No Step 11 bulk/branch import build or field completion implied. |
| D0 | Project folder is `Desktop/New folder/SME Management System` | LOCKED | 2026-09-02 | All docs live here |
| D1 | Working product name is **Duuka** | LOCKED | 2026-09-02 | Folder name unchanged |
| D2 | Docs are the source of truth for the builder agent | LOCKED | 2026-09-02 | See WORKING_METHOD.md |
| D3 | v1 currency is UGX stored as integer shillings | LOCKED | 2026-09-02 | |
| D4 | v1 payments: cash, MTN MoMo, Airtel Money, credit (deni) | LOCKED | 2026-09-02 | MoMo is manual confirm |
| D5 | v1 is not URA/EFRIS, not ERP, not a customer shopping app | LOCKED | 2026-09-02 | |
| D10 | **Superseded.** Not pure A, not B, not fat C. See D30 | LOCKED | 2026-09-02 | Historical: first pick was A |
| D11 | First vertical: **grocery duuka** | LOCKED | 2026-09-02 | Seed a fictional Kampala grocery |
| D12 | No real shop yet for 7-day test | LOCKED | 2026-09-02 | Field test waits; build proceeds |
| D13 | UI language v1: **English only** | LOCKED | 2026-09-02 | |
| D14 | Devices: **owner laptop + attendant phone from day one** | LOCKED | 2026-09-02 | See D15 |
| D15 | Two devices via **thin sync**, not a three-app rewrite | LOCKED | 2026-09-02 | Phases 1–5 one device; phase 6 Postgres outbox. Stock qty from movements. See SYNC.md |
| D30 | **Locked product:** offline-first **multi-shop** PWA | LOCKED | 2026-09-02 | A's till + slim C (many shops, one owner) + B as later WhatsApp digest only. Source: RESEARCH.md + LOCKED_PLAN.md |
| D31 | Many shops in v1, after the till works | LOCKED | 2026-09-02 | Phase 7. Device bound to one shop. Owner sees all shops |
| D32 | No inter-shop stock transfers in v1 | LOCKED | 2026-09-02 | Copy catalogue when adding a shop; stock stays independent |
| D33 | Deni / customers are **per shop** in v1 | LOCKED | 2026-09-02 | |
| D34 | EFRIS / URA still out of v1 | LOCKED | 2026-09-02 | Informal dukas will not type sales into a tax pipe |
| D35 | WhatsApp is a **channel**, not the cash register | LOCKED | 2026-09-02 | Phase 10 at earliest |

---

> **Supersession note (2026-11-24):** D5, D10, D30–D35 describe the earlier Duuka-only v1 and are retained for history. D40–D47 now govern the Kan platform. Where an older decision says "no online store / no AI / no billing / no multi-app", D40–D47 override it.

---

## Open — blocking (answer before scaffold)

No product decision blocks the D51 remediation. The original R1 build gate is historical; no new feature release is unlocked by the audit fixes.

Still needed from the owner for final copy (not blocking code): final UGX plan prices, legal entity name, preferred tagline (default "Kan — your shop, in one place.").

Read `LOCKED_PLAN.md` and `RESEARCH.md` before scaffolding.

Postgres keys (D16) are needed for **phase 6**, not phase 1.

---

## Open — not blocking for phase 1

### D16 — Where does Postgres live for sync?

- Supabase (default if we have a project)
- Vercel Postgres
- Local Docker only until field test

**Status:** OPEN — only blocks phase 6.

### D20 — Product public name

Duuka vs something else (Duka Books, Till, etc.)

### D21 — Receipt printer later?

Assume no for v1. On-screen receipt only.

### D22 — Barcode later?

Assume no for v1. Search + fast-mover tiles.

### D23 — Default owner PIN in development

`1234` is fine in dev. Force change before field test.

---

## Log

Add newest entries at the top.

### 2026-11-25 — Konna Parity Plan, Brand Guidelines & Pwata Inc Details Locked (D48–D50)

Owner locked `Kan-Brand-Guidelines.pdf` v1.0 (Navy `#070D35`, Teal `#42DFD1`, Guava `#FF806B`, Soft White `#FAFAFF`, Noto Sans, clean SVG wordmark), Pwata Inc legal/contact details (`ubombo256@gmail.com`, `0791149592`, Block 5D Entebbe Kiwafu), Supabase Postgres for cloud sync (D49), and Konna pricing converted to integer UGX (`KONNA_PARITY_PLAN.md`).

### 2026-11-24 — Product re-scoped to Kan

Owner asked to transform the project into a Konna-style platform. Locked D40–D47: brand Kan; Uganda/UGX only; first release = public site + dashboard shell; banking/crypto/AI partner-or-defer; Konna is a structural reference only; temporary Vercel domain until a real domain exists. Full teardown, 13 workstreams, 12 releases and tool audit written to `KAN_SCOPE.md`. The 49-test offline till is preserved and becomes the core of R3.

### 2026-09-06 — Phase 5 audited and patched

Close UI existed but duplicated the cash formula, filtered by calendar day, hid variance at 0, skipped the rest screen, and tests wrote Dexie by hand. Added `closeShift` / `shiftCashBreakdown`. Fixture 50k+80k−10k=120k passes via `expectedCash`. 49 tests. Phase 6 released.

### 2026-09-06 — Phase 4 audited and patched

Receive/adjust UI existed but was not owner-only; tests were circular. Owner draw and void screen were missing. Added `receiveStock` / `adjustStock` / `recordDraw` / `expectedCash`, multi-line receive, `/more/draw`, `/more/sales` void. 43 tests pass. Phase 5 released.

### 2026-09-05 — Phase 3 audited and patched

Lib was mostly right. Pay UI was not: cash change dead, extra Add tap, no Split tab, wrong confirm labels, credit without customer possible, no customer detail/ledger, collection could go negative. Patched to match UI_MAP. 35 tests pass. Phase 4 released.

### 2026-09-05 — Phase 2 audited and patched

Gaps: owner PIN had empty shop_id (empty sell grid); PIN auto-submit at 4 digits; buying_price_snapshot=0; cart sat on the nav; no today totals; tests did not call till code. Patched. `tsc` clean, 28 tests pass. Phase 3 released.

### 2026-09-05 — Phase 1 signed off

Verified in project dir: `npm run typecheck` (tsc --noEmit) exit 0; `npm run test` 16/16. Home page seeds, lists 8 products, shows `DUKA-DEMO`, mounts BackupButton. Opening stock movements + devices table + fixed `ugx()` present. Phase 2 released.

### 2026-09-02 — Session closed; handoff written

Planning session paused for ISP switch. Wrote `HANDOFF.md` so the next agent starts there. Phase 1 still not signed off. Phase 2 still not released.

### 2026-09-02 — Phase 1 code arrived, not signed off

Builder wrote Next/Dexie/money/seed/backup. Planning review: schema and seed prices are right; home page does not seed; BackupButton unused; no `.gitignore`; npm install blocked by TLS/proxy so tests never ran. See `PHASE1_REVIEW.md`. Do not start Phase 2 until punch list P1 is done and tests are pasted.

### 2026-09-02 — Plan zeroed after Uganda research

Human asked what works in Uganda and required **multiple shops**. Research: offline till is mandatory (power, data, MoMo outages); WhatsApp is the customer OS not the till; every local POS already sells offline + multi-branch; EFRIS scares informal dukas. Locked **D30**: A's counter + slim multi-shop, one PWA. Wrote `RESEARCH.md` and `LOCKED_PLAN.md`.

### 2026-09-02 — Approach locked

Human locked A, grocery, English, no field shop yet, two devices. Planning chat interpreted two-device as thin sync (D15), not Approach C. Wrote `UI_MAP.md` and `SYNC.md`.

### 2026-09-02 — Planning started

Wrote vision, domain, three approaches, working method, implementation draft.

### D79 Customer profiles and history

The owner confirmed explicit customer-approved links for storefront orders and bookings, owner-only customer exports, and owner review of deletion requests. Outstanding deni and required transaction records are preserved. The seven real shop days, Resend and Steps 21–24 remain pending.

### D80 Loyalty rates and online redemption

Earn one point for each UGX 1,000 of eligible completed merchandise spend after returns. Existing branch sales linked to the customer count. Each point is worth UGX 10 off a connected held-order checkout. The discount applies to one selected product and splits evenly across its quantity in whole UGX. The checkout total stays positive. Returns reduce earned points, and a full merchandise refund or void restores redeemed points. SMS delivery, Steps 21–24, Resend and the seven real shop days remain pending.

### D81 Staff activity and targets

Owners track monthly branch targets in whole UGX against gross completed sales, with voided sales excluded. Periods use Uganda time. Source records identify the staff member when available. PIN sign-ins, bookings and production recorded on a till are visible on that device. Cloud storefront transitions and targets require owner access. SMS delivery, Steps 21–24, Resend and the seven real shop days remain pending.

### D82 Shared booking calendar

The paired owner manages branch services and one recurring availability window per staff member per weekday in Uganda time. Existing appointments retain the booked duration when a service changes. New and rescheduled appointments must fit staff hours and avoid overlaps. Cancellation releases the slot. Earlier device records remain visible for review. Bookings record no payment or deposit. SMS delivery, Steps 21–24, Resend and the seven real shop days remain pending.

### D83 External booking payments and in-app reminders

The owner approved recording externally confirmed payments and refunds with a transaction reference and whole UGX amount. The paired owner agrees the price before collecting money. New shared bookings retain the catalogue price at booking time. Earlier scheduled bookings require their original agreed price to be confirmed once. Deposits reduce the balance due. Completion requires full settlement, and cancellation requires all recorded funds to be refunded first. A later refund preserves the completion record and can never exceed net payments. Service payments stay in the booking ledger and are visible in customer history after consented linking. The calendar shows upcoming reminders for the next 24 hours in Uganda time. SMS delivery, Steps 21–24, Resend and the seven real shop days remain pending.

### D84 Recipes and bills of materials

The paired owner saves immutable branch recipe versions for an active output SKU. Each version captures its output yield, distinct active ingredient SKUs, whole quantities in their catalogue units, and the synced last purchase cost per unit. Versions preserve that estimate when catalogue costs change. Batch planning scales the saved quantities and costs and shows shortages against synced available stock, with expired or reserved goods excluded. Archived or changed-unit inputs count as unavailable. Saving or planning a recipe has no stock or money postings. Existing local production notes remain available. Input consumption, output receipt, exact lot costing, waste, and production traceability follow in Step 39. SMS delivery, Steps 21–24, Resend and the seven real shop days remain pending.

### D85 Production accounting

The owner approved allocating the full ingredient value to usable output and recording full production loss when usable output is zero. Post one confirmed actual run using a saved recipe version on a connected, paired owner till. The planned recipe yield less counted usable output is waste and requires a reason. Use the synced movement ledger, eligible ingredient lots in first-expiry order, and reserve available quantity for existing storefront commitments. Untracked input uses positive unassigned stock at the current last-cost estimate when lot stock is insufficient. Propagate estimated costing to output lots. Split any integer UGX remainder across at most two output lots. Stock, audit history, waste and output valuation commit together. Keep the posted batch code unique within its branch, and reuse the same request when a response is lost. Production loss is recorded on the run and does not withdraw cash or create a debt. Existing till-local notes remain separate from posted runs. SMS delivery, Steps 21–24, Resend and the seven real shop days remain pending.

### D86 Step 40.01 groceries

Validate the grocery profile first using the existing catalogue, till and deni workflows. Its dedicated browser fixture checks the fast-mover grid, offline cash and customer credit sales, partial cash collection, stock quantities and daily till close. No other vertical is signed off in this step. SMS delivery, Steps 21–24, Resend and the seven real shop days remain pending.

### D87 Step 40.02 kiosks

Validate the existing kiosk profile and single-counter cash workflow. The isolated browser fixture selects the kiosk profile, adds a suggested fast mover, makes an offline cash sale with change, verifies the sale survives an offline reload and reconciles the till close. SMS delivery, Steps 21–24, Resend and the seven real shop days remain pending.

### D88 Step 40.03 food shops

Validate the existing food-shop profile using a staple fast mover, offline split cash and credit checkout, partial deni collection and a daily till close. A credit portion requires a selected customer. SMS delivery, Steps 21–24, Resend and the seven real shop days remain pending.

### D89 Step 40.04 bars

Validate the existing Bars profile with offline fast-mover stock, cash and manual MoMo takings, and cash close reconciliation. Bar tabs and automated payment settlement remain deferred. SMS delivery, Steps 21–24, Resend and the seven real shop days remain pending.

### D90 Step 40.05 SMEs

Validate the existing SME profile with an offline credit sale on a single till, then view combined and individual branch totals from the owner overview. Branch reporting preserves the till binding, pending sync work, stock and customer deni. SMS delivery, Steps 21–24, Resend and the seven real shop days remain pending.

### D91 Step 40.06 pharmacy

The owner approved a dedicated pharmacy dispensing mode that requires enough ledger-backed stock with a valid, unexpired date for every unit. Allocate by Uganda-calendar FEFO, including the expiry day. Show the batch, expiry, quantity and stock location before payment. Recheck the reviewed allocations before posting and abort the whole sale if they change. The shared till keeps D62 shortage behavior. Each disconnected till uses its own stock records. Staff verify physical batches before issue. SMS delivery, Steps 21–24, Resend and the seven real shop days remain pending.

### D92 Step 40.07 bakeries

Use the existing paired branch recipe and production workflow. Save a recipe version, pick a batch count, enter the actual usable yield and expiry, and give a reason for lost yield. Production accounting retains ingredient lot links and allocates exact UGX input costs under D85. SMS delivery, Steps 21–24, Resend and the seven real shop days remain pending.

### D93 Step 40.08 restaurants

Use shared owner-only held orders for restaurant tables. A branch may have one open order per numbered table. An owner can add item preparation notes, edit or cancel the order, and settle through the existing held-order checkout. Saving a table order leaves stock, cash and deni untouched. Cancelled and settled orders release the table. SMS delivery, Steps 21–24, Resend and the seven real shop days remain pending.

### D94 Step 40.09 spas and salons

Use D82 and D83 for the spa and salon pack. The paired owner manages the service catalogue, staff hours and appointments in Uganda time. Existing appointments keep their agreed duration and price. Record externally confirmed payments and refunds in the booking ledger and view reminders in the calendar. SMS delivery, Steps 21–24, Resend and the seven real shop days remain pending.

### D95 Step 40.10 laundries

The paired owner records drop-offs with a customer name, item description and piece count. Tickets have four stages: received, washing, ready and collected. Collection confirms the physical handover of all pieces. Tickets track custody independently of the till and booking ledger. SMS delivery, Steps 21–24, Resend and the seven real shop days remain pending.

### D96 Step 40.11 superstores

Use the D58 barcode and SKU lookup at the shared till. Scan or type a code and press Enter, or choose a product manually. Validate a mixed basket with repeated scans, exact cash totals, branch stock and cash close while offline. Physical scanner acceptance follows the hardware step, and per-unit serial workflows follow the electrical pack. SMS delivery, Steps 21–24, Resend and the seven real shop days remain pending.

### D97 Step 40.12 fashion shops

The paired owner records a made-to-order job with a customer, description, piece count, due date and measurements with units. Measurements belong to the job. The job moves through received, in progress, ready and collected. Collection confirms handover of all pieces. Job updates post no stock, till sale or payment. SMS delivery, Steps 21–24, Resend and the seven real shop days remain pending.

### D98 Step 40.13 agro-based products

Use existing whole catalogue units, supplier purchasing and dated produce lots. Track actual receipt quantities, expiry and integer UGX lot costs using the existing batch ledger. Offline checkout follows D62, including earliest eligible expiry first and explicit shortages. SMS delivery, Steps 21–24, Resend and the seven real shop days remain pending.

### D99 Step 40.14 electrical and electronics

The paired owner registers each serial against a synced completed sale and chooses a warranty term from zero to 120 whole months. Zero records the serial without a warranty term. Terms start on the Uganda sale day and end on the same calendar day or the last day of a shorter month. A serial is unique across the business. Registration is limited to sold units after returns. A void stays visible in history and a return requires review because the return ledger records quantities. Offline checkout does not require serial entry. SMS delivery, Steps 21–24, Resend and the seven real shop days remain pending.

### D100 Step 40.15 furniture shops

Publish furniture through the branch storefront. The owner follows D73 for reservations, whole-shipment dispatch and returns, private tracking, and recording exact cash received into the synced open till after handover. Ordinary checkout stays offline. Furniture deposits, SMS delivery, Steps 21–24, Resend and the seven real shop days remain pending.

### D101 Step 40.16 factories

Brian approved local factory production. Reuse the approved recipe versions, whole catalogue units, branch-scoped inputs, counted output and waste rules from Steps 38–39. Local browser acceptance uses fixtures. Release and live data access are outside this approval. Existing deferrals carry forward.

### D102 Step 41.01 Sales Report

Brian approved local Sales Report work. Use the unlocked till branch, Uganda business dates, and the same daily gross sales, posted returns and net sales for screen, CSV and print. Voided sales are excluded from completed sales. Existing deferrals carry forward.

### D103 Step 41.02 Transactions

Brian approved local Transactions report work. Use the authorized till branch and Uganda dates. List completed and voided sale records by sale date and posted returns by return date. Show a voided sale’s original amount and zero net sales, and deduct a return once. Screen, CSV and print use the same rows. Existing deferrals carry forward.

### D104 Release through Step 41.02

Brian approved bringing production through Step 41.02. Publish the locally verified factory, sales report and transactions changes together. Factory browser acceptance used mocked API responses. No later implementation step is authorized.

### D105 Step 41.03 Customers and deni

Use the authorized till branch and Uganda dates. Reconcile opening and closing deni to the signed ledger, with separate credit sales, collections and reversals for the selected period. Use the same rows for screen, CSV and print. Existing deferrals carry forward.

### D106 Step 41.04 Expenses

Use the authorized till branch and Uganda dates. Group expenses by category, count matching cash drawer entries once, and include standalone cash expenses. Screen, CSV and print use the same filtered totals. Existing deferrals carry forward.

### D107 Hosted PostgreSQL only

Brian requires a cloud database for all environments. Use Neon for PostgreSQL and synthetic data in a dedicated non-production test target. Docker and locally hosted PostgreSQL are excluded from the KAN workflow. Offline IndexedDB and sync remain part of the till.

### D108 Step 41.05 Inventory valuation

Use the authorized branch stock ledger through the selected Uganda business day. Preserve negative quantities. Use recorded lot costs and label estimated unallocated costs. Retail estimates use current catalogue prices. Screen, CSV and print use the same rows. Existing deferrals carry forward.

### D109 Step 41.06 Purchases

Report posted goods receipts and supplier returns by Uganda goods date for the authorized branch. Use recorded receipt and original return costs. Quoted orders, legacy review-only records and supplier payments do not contribute to net goods received. Screen, CSV and print use the same rows.

### D110 Sequential report work, starting with Step 41.07

Brian authorized continuing the plan in order until input is required. Verify and release one substep at a time. The Refunds and voids report uses branch-scoped reversals and Uganda posting dates. Undated legacy voids appear in the unfiltered report only. Existing deferrals carry forward.

#### Step 41.08 Staff sales

Attribute completed and voided records to the original seller and Uganda sale date in the authorized branch. Keep unidentified sellers in an unattributed row. Gross sales use completed sales. Screen, CSV and print agree.

#### Step 41.09 Warehouses

Report branch stock movements by location through the selected Uganda business day. Keep till and unassigned stock visible, preserve shortages, and disclose estimated costs. Screen, CSV and print use the same location balances.

#### Step 41.10 Restock queue

Compare branch ledger quantities through the selected Uganda business day with current reorder levels for active products. Include quantities at or below the level, prioritizing zero and negative stock. Screen, CSV and print share the queue.

#### Step 41.11 Stock transfers

Report cloud transfers involving the authorized till branch, including same-branch location moves once. Filter on Uganda creation dates and show the latest status and product-line count. Screen, CSV and print share the same rows.

### D111 — Step 41.12 branch till cash statement (2026-12-18)

Brian approved the recommended branch till cash scope. Use posted cash tenders and cash movements, with void reversals dated from the stock ledger. Omit a legacy undated void together with its original cash tender and disclose the count. Opening float and counted cash belong to the shift record. Use Uganda dates and the same ledger rows for screen, CSV and print.

### D112 — Step 42 Live Dashboard (2026-12-18)

Brian authorized Step 42. Show the current seven Uganda calendar dates and compare against the preceding seven. Reconcile net sales, completed sales, deduplicated expenses, customer deni, stock alerts and channel state to the selected branch. Signed-in owners can switch eligible business branches. A paired branch can show its local till books when the cloud is unavailable.

### D113 — Step 43.01 new-order notifications (2026-12-18)

Use the accepted online checkout as the durable notification event, keyed by its order ID. Show the latest 25 from the authorized branch in the in-app centre, including orders that subsequently changed status. Keep the display preference on the owner’s device and show a retry control on refresh failure. External delivery remains deferred.

### D114 — Step 43.02 verified staff activity (2026-12-18)

Brian chose server-verified cross-device staff alerts. Record successful staff PIN sign-ins and explicit till locks on the paired device. Verify the branch token and staff PIN before exposing an event to remote owners. Match the sign-out to its verified sign-in and deduplicate replays. Unverified events stay visible in the till’s local history and are never sent later from an offline queue.

### D115 — Step 43.03 stock exhaustion (2026-12-18)

Use the same branch quantity ledger as Restock. Show one in-app event when an active product goes from positive stock to zero or below, and allow another event after recovery. Group entries posted at the same timestamp, keep the most recent 25 crossings within 14 days, and keep storefront sellable availability and expiry notifications as their own existing workflows.

### D116 — Step 43.04 least-purchased notification (2026-12-18)

Brian approved including zero-sales products. Show one daily in-app ranking for the previous seven completed Uganda calendar days, up to five active products with positive current branch ledger stock. Rank by completed sale units minus recorded line-return units posted in that window, with product name and ID as tie-breakers. Refresh the current ranking from synced data and keep the display preference on the device.

### D117 — Step 43.05 till close report notifications (2026-12-18)

Brian approved in-app notifications for completed till closes. Reuse the closed shift as the event identity so sync replays and later reconciliations do not add another notification. Link to the authorized branch’s recorded close totals and show local closes on the paired till. Scheduled and external report delivery remain separate.

### D118 — Step 43.06 near-expiry notifications (2026-12-18)

Reuse the existing 30-day expiry warning and Uganda date boundaries, including expiry today. Report one entry per tracked lot with a positive movement-ledger balance. Keep the paired till’s local view and preserve the expired-stock warning. Device preferences control in-app display.

### D119 — Step 43.07 most-purchased notifications (2026-12-18)

Use the same completed Uganda date window and posted sale/return ledger as least purchased. Rank up to five active products with positive net units sold, including products that have since exhausted stock. Each device can show or hide the in-app ranking.

### D120 — Step 44 daily sales reports in-app (2026-12-18)

Brian selected an in-app Reports inbox. Owners opt the paired branch into the previous completed Uganda business day’s sales report. Save one tenant-scoped snapshot per branch and day with a CSV export, retry failed generations on later scheduler runs, and preserve saved figures as generated from synced books. Resend, SMS and other external delivery remain deferred.

### D121 — Step 46 before subscription billing (2026-12-21)

Brian approved PWA installation and upgrades ahead of Step 45. Billing stays blocked on a real provider. Physical phone acceptance stays pending by request. Keep all previous deferrals and the offline till rules.

### D122 — Step 47 Android client (2026-12-21)

Brian approved Android with Expo after Step 46. Keep the web till, tenant checks and sync contract in a restricted Android WebView. Test builds use a separate package and test signature. No store publication or production signing. Physical phone checks, Step 45 and all previous deferrals remain pending.

### D123 — Step 48 iOS simulator preview (2026-12-22)

Brian approved the Expo iOS simulator preview only. Share the restricted till and sync contract. No developer credentials, distribution signing, physical iPhone test or store publication. Keep Android field acceptance and all earlier deferrals pending.

### D124 — Step 49 Windows preview (2026-12-22)

Brian approved .NET 10, WebView2 and a test-signed MSIX installer. Keep one stable per-user profile across updates. Test with disposable signing credentials and isolated shop data. Public signing and distribution, physical device checks and previous deferrals remain pending.

### D125 — Step 50.01 optional barcode and QR scanner (2026-12-22)

Brian approved proceeding after the Windows preview. Use the planned USB or Bluetooth keyboard-wedge reader with an Enter suffix. Preserve manual sale and offline checkout. No printer, drawer or register work. Actual reader acceptance requires hardware. Prior deferrals stay open.

### D126 — Step 50.02 optional thermal receipt printing (2026-12-22)

Brian authorized the thermal printer step and deferred physical scanner testing. Use the existing 80 mm ESC/POS profile through a user-selected USB printer with system print fallback. Only print on request after checkout or from receipt history. Never retry automatically, post another transaction or trigger a drawer. Retain all previous deferrals.

### D127 — Step 50.03 cash drawer

Brian approved explicit cashier opening after a completed sale with a positive cash portion, including split payments. Without a sale, require the signed-in owner to confirm their PIN. Printing, reprinting, credit-only and MoMo-only sales never trigger a drawer pulse. Reuse the optional USB ESC/POS printer connection. Keep checkout independent and all earlier deferrals including physical scanner and printer tests.

### D128 — Step 50.04 touchscreen register

Brian approved the next hardware substep. Reuse the shared desktop till and Windows client. Offer on-screen entry for cash on wide touch displays without requiring hardware. Keep all earlier deferrals including physical peripheral acceptance.

### D129 — Step 51 tenant-data assistant

Brian authorized Step 51 and deferred all physical hardware testing. Use Groq GPT-OSS 20B with a bounded classification task. Require a cloud owner, a verified branch owner PIN and the existing Enterprise entitlement. Only a limited vocabulary of question words goes to the provider. Kan calculates the answer from synced records. Report navigation requires confirmation. No model-initiated ledger writes or money actions. Earlier deferrals remain open.
