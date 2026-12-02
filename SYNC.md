# Sync — two devices, then many shops

The owner watches from a **laptop** while attendants sell on **phones**, possibly in **different shops**. IndexedDB cannot do that alone.

This is **not** a public multi-tenant SaaS (no billing, no self-serve empire). It is **one business**, many shops, each till offline-first. See `LOCKED_PLAN.md`.

## Current protocol correction — D51 (2026-11-26)

- Protocol v2 uses an explicit table allowlist. Device tokens, businesses and accounts cannot be created or changed through sync. Existing shop/user IDs and every referenced parent must belong to the paired shop/business.
- The local DBCore outbox middleware saves business mutations and their outbox entries in one IndexedDB transaction. Projection-only stock/balance updates never upload stale catalogue rows. Catalogue edits carry changed-field patches.
- Outbox sequence numbers preserve order even when writes share a timestamp. Bounded pushes preserve local transaction groups. A server batch commits atomically and returns acknowledged mutation IDs; HTTP 200 alone never marks rows synced.
- Pulls use complete shop snapshots in a repeatable-read transaction, not timestamp deltas. This deliberately trades bandwidth for correctness while the thin-sync data set is small. Client application is atomic, skips unsent edits, recomputes stock and deni from movements/ledger, and advances its cursor only after commit.
- Serializable push conflicts are retryable. A second distinct void reversal is rejected; replays of the same UUIDs are idempotent. Closed shifts are mutable state, not append-only events.
- A till token remains bound to the shop paired at setup; changing the owner's local selected shop does not change token scope. Other shops' mutations remain pending until that shop is paired on a device.
- Isolated Neon multi-client integration passed in D51, including cleanup assertions. Physical two-device field sign-off has not been repeated.

## Catalogue extension — D58 (2026-11-30)

Product metadata/variants stay in the atomic outbox. Codes are unique per branch across active and archived SKUs; parent references must be same-branch base products. Units lock after movements or sale lines. Integer prices and active business SKU quotas are enforced server-side, including direct HTTP callers. Failed uploads retain local work without acknowledgement.

Pushes have a 1 MB UTF-8 budget plus the item cap and never split transaction groups. Uploaded raster thumbnails are bounded to 90,000 characters. The server stores private bytes and snapshots contain versioned references, excluding private bytes/browser caches. `/api/catalogue/photos/[productId]?v=...` requires a paired device bearer token, same branch and exact version; responses are private/no-store. Tokens never appear in image URLs. Four concurrent fetches maximum, with deadlines, populate IndexedDB without outbox mutations. An upload's own cache survives reference conversion. Backups include cached bytes, attempt bounded warming and count missing caches instead of blocking financial recovery. External HTTPS images remain links. Image removal/replacement invalidates prior caches/private data.

Apply `prisma/changes/20261130_catalogue_variants.sql` through the guarded opt-in script before application deployment. Additive parent/label/private-data fields and validated FK/index preserve existing products. Roll back the application without dropping data. Prisma remains 5.22.0.

## Original design (historical where superseded above)

## Principle

1. Build the till **offline-first on one device** (phases 1–5).
2. Add this sync layer (phase 6) for a **second device on the same shop**.
3. Then Phase 7: add shop 2; each device token is bound to one `shop_id`.
4. Do not add billing or public signup.

## Mental model

```
Shop 1 till phone        Shop 2 till phone        Owner laptop
     │                        │                        │
     │  Dexie (that shop)      │  Dexie (that shop)      │  Dexie (all shops, online)
     └──────────┬─────────────┴──────────┬─────────────┘
                │                        │
                └──────────┬─────────────┘
                           ▼
              Postgres: one Business, many Shops
```

A till device **only pulls/pushes its shop**. The owner token may pull all shops in the business.

- **Sales, tenders, stock movements, deni ledger, cash movements:** append-only. Client generates UUIDs. Server inserts if new; never overwrite a completed sale (void is a new status change with rules).
- **Products, customers, users, shop settings:** last-write-wins using `updated_at` (ISO timestamp from client is untrusted for LWW — server sets `server_updated_at` and clients send `updated_at`; on conflict, **server timestamp wins** for catalog; for sales, first write wins).
- **`product.stock_qty` is not a synced field.** Quantity is the sum of stock movements (plus opening receive). Each device applies movements and recomputes qty. If you last-write-wins the qty number, two offline sales will lose a unit.

## Identity

- Business has an owner PIN
- Each shop has `shop_code` (human, e.g. `NATEETE-4K2P`) and `id` (UUID)
- Pairing a till: `shop_code` + owner PIN → **device token scoped to that shop**
- Owner laptop: owner PIN → token scoped to the **business** (all shops)
- Token stored locally; sent as `Authorization: Bearer …`
- Attendant PIN is checked locally after users are synced (and on server when pairing is not needed for every unlock — daily unlock stays local so offline PIN works)

Offline PIN must work. That means `User.pin_hash` is in Dexie.

## Outbox

Every local mutation:

```
OutboxItem { id, table, row_id, op (insert|update|void), payload, created_at, synced_at }
```

When online, flush outbox in created_at order, then pull.

Pull: `GET /api/sync?since=<server_cursor>` returns rows per table + new cursor.

Push: `POST /api/sync` body `{ mutations: OutboxItem[] }`

Idempotent: same UUID insert twice is OK.

## When to sync

- App foreground
- After each completed sale (if online; else outbox)
- `Sync now` button
- Network back online event

Never block the Charge button on a fetch. Write local, attempt sync in background.

## Server stack (keep small)

Same Next.js app:

- Prisma + Postgres (Supabase Postgres or Vercel Postgres — pick what the human has keys for; default **Supabase** if unset, document in `.env.example`)
- Route: `/api/sync` and `/api/pair` (create shop / join shop)
- No Redis, no queues, no GraphQL

If Postgres is not configured, the app **must still sell offline**. Sync buttons show `Cloud not configured`.

## Pairing API (sketch)

`POST /api/pair/create` → { shop, shop_code, token, owner user }

`POST /api/pair/join` { shop_code, pin } → { shop, token, snapshot }

`POST /api/pair/rotate-code` owner only

## Phase 7 extra (many shops)

- `POST /api/shops` owner only: name, optional copy_products_from_shop_id
- List shops for owner
- Device cannot change `shop_id` after pair
- Owner UI shop switcher; attendant has none
- Reports endpoint: today totals grouped by shop_id

## What we are not building

- Row-level sharing between different owners
- Stripe/MoMo subscription billing
- Admin superuser dashboard
- Real-time websocket (pull/push is enough; owner may be 5–30s behind)

## Conflict example (must be correct)

1. Phone offline sells last 2 soaps.
2. Laptop (stale) also sells 1 soap.
3. Both come online.

Result: 3 sale rows exist. Stock movements: −2 and −1. Qty can go negative. That is **correct** per domain (negative stock allowed). Do not drop a sale.

## Tests the builder must add in phase 6

- Two clients: insert two sales with different UUIDs; both persist
- Same sale UUID pushed twice; only one row
- Stock qty on each client equals sum of movements after pull
- Outbox sale completes while `fetch` is failed (offline)

## Cloud branch pairing — Step 05 (2026-11-28)

`POST /api/platform/pair` requires the owner session, existing branch ID, stable device UUID and owner PIN. First connection sets the native business owner PIN; subsequent connections verify it. One serializable transaction preserves business/shop IDs, resumes or issues a branch-bound device and reads a full protocol-v2 snapshot. Foreign tenants and device rebinding fail. It never creates another business or shop. Responses are private/no-store; cross-origin requests are refused when Origin is supplied.

The browser validates branch/parent IDs and integer amounts, then commits books and device credentials together in Dexie without outbox echo. Stock and deni are derived from ledgers. Interrupted activation resumes from committed device records. Other-branch books or unsent work block import: keep them and use an empty browser profile. Legacy create refuses signed-in cloud accounts. Offline PIN selection respects the paired branch; normal sync retains its scoped token. Physical two-device and recovery drills remain Steps 08–09.

## Credit sync recovery follow-up — Step 05 (2026-11-29)

Balance projection is scoped to customer IDs in the batch’s customer/deni mutations. Cash/catalogue-only batches do no credit projection work. Each affected balance is derived from its complete shop-scoped ledger, including zero sums and duplicate replay; incoming client balances remain ignored. The 45-second serializable transaction bound and atomic acknowledgement contract remain intact. Existing lifecycle backoff retries durable pending IDs after a temporary failure.

`KAN_SYNC_INTEGRATION=1` enables the isolated Neon suite. `KAN_SYNC_PROFILE=1` prints status/timing/query-count diagnostics without SQL, parameters, device tokens or customer records. Its direct-route mode injects one P2028 after a real balance write, proves rollback with no acknowledgement, then retries/replays and reconciles credit, collection, void and close. `KAN_SYNC_BASE_URL=https://kan-sme.vercel.app` selects deployed HTTP instead; no fault injection is sent to production. First privately compare fixture database identity to the selected deployment, and verify its Git SHA. Only generated tenant IDs are created/deleted; cleanup asserts their absence. Default tests do not connect to Neon.

Step 05 deployment acceptance requires matching Vercel READY SHA, green CI (including render/offline/pairing browsers), and the scoped live HTTP suite with verified cleanup. The commit’s `acceptance/live-sync` status records that final result. Physical two-device convergence remains Step 08; seven shop days/recovery remain Step 09. Resend delivery stays deferred under D56.

## Step 06 — authenticated writes and staff lifecycle

Protocol-v2 push now includes `actor: { id, pin }` alongside mutations, over same-origin HTTPS. PIN proof is held in page memory only and cleared on lock; native entry remains usable offline. Missing/wrong/disabled/foreign actor proof is rejected without acknowledgement; attempts are counted in a device-scoped audit bucket (five in thirty seconds). The committing transaction rechecks current native role and branch. Device-scoped GET snapshots remain the trusted offline replication capability, including PIN verifiers. Refresh can update user access even when proof is missing and business work remains pending; application still skips unsent rows and retains local ledgers.

`POST /api/till/staff` uses the paired device plus owner PIN, with list/create/update actions, a stable create ID and expectedVersion on edits. Active native employees plus legacy non-owner accounts count toward the plan; disabled users and the owner do not. Names/roles/PIN/active changes and failed PIN attempts are audited without credentials. Staff changes are online-authoritative on paired tills, avoiding stale outbox snapshots that revive disabled staff. Ordinary sync may only acknowledge identical user snapshots; old differing lifecycle records stay pending for owner review. No outbox is deleted or falsely acknowledged. Email invitations and temporary-password notification creation are retired.

Owner-only stock/credit voids and cash draws/expenses remain enforced. A manager can manage branch inventory; an attendant can post own sales/collections/shifts but cannot target another actor’s records. Sale stock and credit totals are validated for employee writes so disguised adjustments or duplicate ledger events roll back. Owners can close disabled users’ shifts. Offline disable/reset propagation and physical two-device convergence still require the Step 08/09 drills; do not promise instant remote disable on a disconnected till.

Opt-in verification: `KAN_STAFF_INTEGRATION=1 node node_modules/vitest/vitest.mjs run __tests__/staff-lifecycle.integration.test.ts`; set `KAN_STAFF_BASE_URL=https://kan-sme.vercel.app` only after privately matching fixture DB identity and checking the deployed SHA, to exercise real HTTP with browser Origin headers. Fixtures have generated IDs and cleanup assertions. Default CI uses fake IndexedDB plus mocked browser transport, never live merchant records.

Step 06 compatibility: owner-only staff management lists older non-owner email logins and can disable them, revoking sessions and freeing their quota slot; owner accounts are protected. Paired access rows always refresh from the authoritative server even if an older client queued a differing user edit. That old intent stays in the outbox without acknowledgement, rather than reviving access. Switching users in another tab discards the old in-memory proof and refreshes native till views.

## Step 07 read-only owner branch overview

`GET /api/platform/overview[?shop=<id>]` requires the HttpOnly owner account session; a native/device token alone is insufficient. The server validates the account/session and reads only active authorized shops in one repeatable-read transaction. Unknown, foreign and inactive selected IDs return the same 404; employees receive 403; missing/expired/revoked/inactive credentials receive 401. All responses are private/no-store. Only aggregate sales/tender counts, branch names/IDs, business identity, business day and retrieval time are returned, never user/PIN/device credentials or individual customer books.

Today uses [Uganda midnight, next Uganda midnight); completed sales only, with one sale count irrespective of split tenders. Cash/MTN/Airtel/new-credit totals reconcile to revenue with safe integer checks. No local import, outbox acknowledgement or token/session selection occurs. This endpoint does not claim unsent offline activity is current. Manual refresh gives a new cloud snapshot. Opt-in `KAN_OVERVIEW_INTEGRATION=1` runs fixture-scoped Neon acceptance; `KAN_OVERVIEW_BASE_URL` selects real HTTP only after matching deployment/database identity. Cleanup asserts absence of generated tenants. Physical two-device convergence remains Step 08.

Step 07 access freshness: returning to the tab, focusing it, or a native session event clears the displayed snapshot and rechecks the current cloud session. Fetches have a 35-second client deadline and consume error bodies; a failed request shows retry guidance rather than stale totals.

## Step 08 concurrency preflight and physical gate

Completion update (2026-11-30): the bounded physical Android/PC drill passed,
including offline receipt reload, concurrent cash sales, committed-response loss
and exact replay, credit/collection/void/close convergence, cached PIN reset and
disable/reactivation with retained pending IDs, negative-stock warning and
foreign-branch isolation. Both native books and both generated cloud fixtures
were removed only after reconciliation, with absence assertions. See
STEP08_DEVICE_ACCEPTANCE.md for IDs, device versions and test methods. Earlier
pending statements below are historical checkpoints. Fresh-device recovery and
seven shop days remain Step 09; Resend remains deferred.

Serializable Prisma P2034 conflicts return retryable 503 without acknowledgement. Local durable mutation IDs stay pending for the existing backoff/retry; business-policy conflicts remain 409. The new regression injects a write conflict after a write, verifies rollback/no acknowledgement, and retries the same ID exactly once. The isolated Neon/HTTP suite now has a two-connection pool and launches two device-token pushes concurrently, performs one explicit retry only for transient 503, replays the identical first batch and compares both snapshots. Its initial two units minus three cash units sold produces stock -1; credit/collection/void/close still reconcile to customer credit -2,000 and expected cash 67,000. This is automated API preflight, not two physical phones.

Follow STEP08_DEVICE_ACCEPTANCE.md for the physical offline/reopen/concurrency/replay/PIN/void/close record. Step 08 remains incomplete until reconciled physical-device evidence is recorded; Step 09 is not unlocked by a green CI or token-based integration test.

Step 08 pairing correction: POST /api/pair/join and /api/pair/rotate-code return private/no-store 410 legacy_pairing_retired. Cached PIN verifiers and a device token do not authorize owner device issuance or code rotation. Setup → Join existing shop opens owner workspace → Connect till, using the already verified owner session + PIN, stable device ID, tenant checks and atomic v2 snapshot installer. Existing local books are preserved; old standalone branches without an owner account need an explicit migration/recovery workflow rather than hash-only joining.

## Step 09 backup/restore recovery (D57)

Version 3 backs up all business tables and the exact pending outbox together in
one read transaction, excluding devices, bearer tokens and in-memory PIN proof.
Restore validates references, integer amounts, sale balance and queue metadata
before one atomic replacement. V3 suppresses middleware requeue and reinstates
original pending IDs/sequence/groups; legacy v1/v2 rebuild bounded sale cohorts.
Stock and customer balance are derived from restored ledgers. A generation/token
guard prevents pre-restore HTTP pulls or acknowledgements from rewriting the
new books. The native session, device token/cursor/binding and pairing UUID are
cleared after commit. Fresh-browser destination emptiness is rechecked inside
the write transaction.

Same-branch owner-session/PIN reconnect validates the complete server response
but commits only device credentials when local books exist. It never replaces
restored rows or acknowledges pending entries. Unlock as owner to push through
the existing transactional sync contract and refresh authoritative staff state.
Foreign/mixed branch destinations still fail. Invalid proof, conflicts and
unsupported lifecycle edits keep pending work for review. A cloud-only recovery
can recover committed rows only; lost unsent data requires an external backup.

STEP09_RECOVERY_ACCEPTANCE.md records mocked browser vs real HTTP evidence and
limitations. The real seven-shop-day field test remains pending, independently
of the recovery implementation, under the owner's explicit D57 instruction.

## Step 11 bulk and branch catalogue import (D59)

CSV/XLSX imports reuse the authorized catalogue service inside one IndexedDB transaction. Every opening quantity has one receive movement and shares the durable outbox group. Invalid files fail as a whole; duplicate name/SKU/barcode rows (including archived products) are skipped without price/stock changes. Retry creates no second opening movement. Files are bounded to 100 rows/256 KB; values-only XLSX expansion is limited and formulas/macros/external links/merged cells are refused. Blank imported SKUs receive stable name-derived SHA-256 codes, so another till or copied branch cannot silently repeat the same opening import under a random new code. A stale server conflict keeps its pending work. New products only: this import never updates an existing SKU. Workbook codes must be text to preserve leading zeros.

Standalone branch copy uses an owner-authorized atomic transaction, a same-business source and the current destination branch. Source and destination IDs differ; variant parents are remapped, stock is zero and no stock/sale/credit ledgers are copied. Cached raster images can be copied locally; uncached private images require loading first. Local copy payloads are limited so the full transaction fits the existing sync byte budget.

Paired tills load source metadata through private owner-session GET `/api/platform/catalogue-copy`. POST preview/copy validates both active branches, current owner account, selected IDs and active business SKU quota in a serializable transaction. Confirmation also requires the native owner PIN with the existing failure/lockout audit. A hash of source/target metadata and current usage rejects stale previews. Exact repeats skip existing target names/codes, including after lost responses. Concurrent conflicting writes return retryable 503, not acknowledgement. Private source images are copied as private bytes with new destination references; the source reference is never leaked to another branch. The destination till then pulls its existing binding; unsent work stays protected. No device token/PIN proof/session is copied or rebound. The legacy token-only `/api/shops` GET/POST are retired with private/no-store 410; use owner workspace/overview and the new authorized copy flow.

Local import/copy keeps working offline; business quotas remain authoritative on cloud sync. A quota-conflicting offline batch stays pending for owner review and is never falsely acknowledged. No remote action can erase it to make sync appear healthy. Follow STEP11_IMPORT_ACCEPTANCE.md for operation, fixture cleanup and the exact-SHA deployment gate. Step 12 and seven real shop days are not completed by these checks.

## Step 12 batch ledger — D61–62

Additive Batch metadata and nullable SaleLine/StockMovement batch references preserve old rows. New lot metadata is immutable and requires exactly one matching positive receipt (same reference/time/product/cost). Batch quantity uploads are ignored; projection-only local changes never queue. Server sync checks lot scope, product/cost, eligibility at captured sale time and per-lot sale/void quantity reconciliation inside the committing serializable transaction. Exact replay creates no new receipt/sale/void; concurrent offline overselling is allowed and retryable conflicts remain 503 without acknowledgement. Server does not retroactively reallocate an offline sale or change its historical cost.

Full snapshots/pull/pair/restore derive tracked lot balances from stock movements, including negative balances; calendar dates are normalized without converting them to the PC timezone. V3 backups preserve receipt/sale atomic cohorts and validate lot references/costs/receipt linkage. Legacy unlinked batches remain readable but require owner review. Older tills can still record unallocated sales/receipts, rather than blocking offline work; new views expose that balance explicitly. Batch-aware pending writes require a batch-capable deployment. Preserve private backups/outbox and prefer a forward fix to rolling back to a server that cannot understand the new fields.

Apply only `prisma/changes/20261130_batch_ledger.sql` via `KAN_BATCH_SCHEMA=1 node scripts/apply-batch-schema.cjs`; no db push/reset. It adds eight columns, two concurrent reference indexes and validated nullable foreign keys. Existing rows are unlinked by default; Prisma remains 5.22.0. Step 13/warehouses, seven real shop days and Resend are not completed by this change.

## Step 13 location accounting — D63

No schema change. Warehouse is already replicated before Batch. New named-location receipts include Batch.warehouse_id in the same atomic receipt/outbox cohort; retry compares that immutable link. Server validates same-shop and active location on new lots; existing lot metadata/location remains immutable. Location names are normalized, unique per branch (including inactive names), and immutable; serializable sync protects concurrent name creation. Invalid/foreign/employee writes receive no acknowledgement. Backup validation now includes warehouse references and branch consistency before replacement. Pairing/snapshot retain their existing scoped-reference checks. Reports derive balances/valuation from the merged stock ledger, not uploaded product/batch quantity projections. V3 restore retains original pending IDs/cohorts. Legacy/unlinked movements stay Till / unassigned, current-cost estimates; no fabricated relocation or opening receipt. Step 14 transfers are not implemented by these changes.

## Step 14 authoritative transfers — D64

GET/POST /api/platform/transfers is private/no-store and owner-session only. Writes additionally authenticate the current native owner PIN in the serializable transaction, recheck session/account/branches/locations/mapped SKUs and enforce the state machine. Stable transfer IDs and deterministic xfer:<id> source/receipt/return IDs make lost-response retries safe; immutable JSON manifests carry per-slice product mapping, costs, estimate flags, dates, actor IDs and transition times. Competing dispatches retry P2034/P2002 as 503, and receipt/return cannot both commit. PIN failure audits commit without stock changes.

StockTransfer metadata stays cloud-authoritative, outside ordinary device sync; owner history has state filters and cursor pagination so old open shipments stay actionable. Branch snapshots include only that branch's ledger rows and lots, not foreign branch books. Server-generated destination batches have one ordinary receive movement per batch for compatibility with the batch ledger. Transfer-out/return movements are accepted when validating later ordinary sales against existing cloud lots, but client uploads of those types or xfer-prefixed posting IDs/references are refused. V3 backup preserves synced transfer rows with an empty pending queue and validates uncertainty flags/references before replacing books; legacy V1/V2 reconstructed server-only postings need owner review and must not be falsely acknowledged.

Apply only prisma/changes/20261201_transfer_cost.sql through KAN_TRANSFER_SCHEMA=1 node scripts/apply-transfer-schema.cjs after verifying database identity. One additive Batch.cost_estimated boolean defaults false for existing rows; no reset, destructive schema push or ORM upgrade. Client proof remains page memory only; reload recovery stores only public draft intent/ID in sessionStorage, never owner PIN/token. A lost reply requires refresh/retry of the same shipment/action. Transfer completion is acknowledged only after DB commit; local till refresh can fail independently without undoing the committed transfer.

## Step 15 supplier ledger — D65

GET/POST /api/platform/suppliers requires a current owner account session and private/no-store responses. POST authenticates the native owner PIN inside the same serializable transaction, rechecks session revocation/expiry, active account/branch and same-business scope, then commits supplier metadata or ledger entry, balance projection and audit together. Failed PIN attempts are audited without financial writes. Stable command IDs plus canonical payload fingerprints in the existing AuditEvent table make create/edit/bill/payment/reversal replay safe even after contact revisions or balances change. Different intent under the same ID conflicts. Concurrent payments write the same supplier projection and cannot jointly overpay; conflicting transactions return retryable 503 without fabricated acknowledgement. Unique normalized names, bill/payment references and reversal links guard distinct-request duplicates.

SupplierLedgerEntry and managed suppliers are cloud-authoritative outside ordinary device sync and native snapshots. Token-only device uploads cannot create or change them; unsupported mutations stay pending for review, never falsely acknowledged. The API derives balances from the ledger, supports branch-scoped supplier search and paginated posting history, and excludes all legacy rows until explicit reconciliation. Ordinary stock/cash/deni/outbox/close semantics and device bindings remain unchanged. Public recovery commands in sessionStorage contain no PIN, account session or device token. No client totals/projections are trusted. Fresh owner-authenticated reads recover committed history; till JSON backup/restore does not export or replace cloud supplier books.

Apply only prisma/changes/20261201_supplier_ledger.sql via KAN_SUPPLIER_SCHEMA=1 node scripts/apply-supplier-schema.cjs after privately matching production/database identity. Three additive Supplier columns mark managed accounts/reserve names/guard contact revisions, plus the immutable entry table and its constraints/index. Existing balances default to legacy. Preserve additive schema/history on rollback; use a forward fix and never reset books. Prisma remains 5.22.0.

## Step 16 purchasing — D66

GET/POST /api/platform/purchases is private/no-store and owner-account scoped. POST rechecks account/session revocation/expiry, branch, native owner PIN, managed supplier, mapped SKU/unit and receipt location inside the committing serializable transaction. Stable public command IDs/canonical fingerprints use AuditEvent; order, event, stock, lots, supplier ledger/projection and audit commit together. Same-ID retries are safe; changed intent conflicts. Concurrent receipts/returns write the same purchase and supplier rows, forcing retry/revalidation before over-receipt or over-return can commit. Distinct invoice references and unique existing-bill links prevent double supplier debt. P2034/P2002 return retryable 503; no false acknowledgement.

Purchase and PurchaseEvent metadata are cloud-authoritative, outside device sync. New buy:<command> lot/movement/reference identifiers and purchase_return movement types are server-only; ordinary uploads are refused and stay pending. Existing server-created purchase lots remain valid for native sales, original voids and stock counts. Branch snapshots include only that branch's ledger/lots, preserving D62 FEFO and exact historical cost. V3 backups/restore retain synced buy: IDs and original receipt/return rows without requeue; older reconstructed server-only work requires owner review. Cloud purchase and supplier history is recovered by authenticated reads, separate from the till JSON backup.

The native till must upload its own pending work before stock posting; other disconnected tills can still have unsent activity. Successful cloud posting is acknowledged separately from cloud/native refresh. A failed refresh never invites a second receipt. Public recovery commands exclude PIN/session/device credentials and preserve the same ID after reload. Changing cloud branch never changes native selection/binding. Supplier refunds/credits extend the Step 15 signed ledger; linked goods entries cannot be reversed without goods. No till-close formula changes.

Apply only prisma/changes/20261201_purchasing.sql using KAN_PURCHASE_SCHEMA=1 node scripts/apply-purchase-schema.cjs. It adds four nullable/defaulted Purchase fields and the PurchaseEvent table/constraints/index, then transactionally expands the supplier-entry kind check to receipts, original returns and refunds. Existing purchases remain legacy; no automatic financial or stock conversion. Existing production database identity/configuration was verified in Step 15 and is reused unchanged. Prisma stays 5.22.0. Preserve all additive schema/history on rollback and prefer a forward fix; never reset books.

## Step 17 pricing provenance

Product.promotion is an authoritative read-only cache of one published rule, downloaded with existing product snapshots and included in native JSON backup. Ordinary uploads cannot publish it. Only online owner session + current native owner PIN may publish; original rules remain immutable AuditEvent records for late offline sales. A later non-overlapping window replaces the cache, never old sale lines. Catalogue price edits remember the previous authorized list price for offline validation.

SaleLine.pricing captures integer list/applied unit prices, catalogue/promotion/override source, rule reference or owner reason. Local tills validate eligibility/role before atomic sale/outbox writes. The server validates new lines against original published rules and branch, date and actual seller role. Existing identical lines replay without repricing; original void/stock/deni and cash close preserve charged amounts. Older unannotated prices must match a current/remembered authorized list price, otherwise remain pending for owner review. Backups validate pricing consistency and owner override attribution; old formats/empty provenance remain legacy, never fabricated. Cloud publication/catalogue history is recovered through authenticated cloud access, not invented from a till backup. Device clock/sync delay can require owner review; no claim of tamper-proof offline timestamps.

## Step 18 shared order checkout

HeldOrder metadata and immutable invoice JSON are recovered through authenticated owner cloud access, outside the native sync table allowlist. Connected owner checkout serializes the order and ordinary native books in one PostgreSQL transaction, using the existing sale validator. Sale.held_order_id is a unique nullable link; held:<order-id> identity is reserved for the internal checkout service. Ordinary device sync cannot mint/repost held-origin sale postings; owner original voids remain allowed and preserve the origin. Preview/create/edit/invoice/cancel post no financial rows. Current quote hash/revision protects price review; current stock/cost is allocated at commit without blocking a stock shortage. Stable public command fingerprint recovers a lost response without PIN/device/session credentials. A completed order stays completed after a later ordinary owner void.

Native snapshots and JSON backups preserve linked sale origin, pricing/cost slices, tender and deni rows. Validate origin consistency before destructive restore. Cloud order/invoice/audit metadata is recovered by signing in; it is not reconstructed from local text-only orders. A synced downloaded held sale has no pending insert cohort. Legacy pending held-origin postings remain for owner review; do not silently discard or acknowledge rejected work. Ordinary till sales remain offline. Never bind another branch just to inspect an order.


## Customer return posting

The connected owner return service commits native stock, deni and refund cash rows plus the command audit in one serializable transaction. The reserved ret: IDs and return movement types cannot be uploaded as ordinary device writes. Cloud pulls and native backups preserve the return movements for stock, reports and shift close. Owner cloud history preserves payment allocations and external references. Stable command IDs allow replay after a lost response or after the refund shift closes.
