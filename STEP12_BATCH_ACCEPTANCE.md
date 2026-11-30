# Step 12 — batch and expiry accounting

Authorized by D61–62 on 2026-11-30. K09.06 seven real shop days remain **0 verified**, deferred for the actual field test. Resend remains incomplete. Step 13 is not authorized.

## Scope and accounting policy

- K12.01: owner/manager receipts atomically save lot code, optional production/expiry date, integer unit cost and a linked positive stock movement. Stable receipt IDs prevent duplicate retry stock. Tracking remains enabled once used.
- K12.02: non-expired FEFO, then undated receipts, then receipt time/ID. Uganda dates include the entire expiry day. Expired stock stays visible and is excluded from allocation. Shortages never block a sale: the unallocated slice captures the SKU last cost as an estimate. A warning directs the keeper to review stock and avoid expired goods.
- K12.03: one sale line per lot/cost slice preserves exact UGX without rounded weighted costs. Owner void restores the original allocations, including unallocated quantities, and reverses credit through the existing deni ledger.
- K12.04: server validates branch/product/cost/receipt links and matching sale/void movements transactionally; uploaded quantities are ignored. Concurrent offline allocations can produce negative lots; the ledger preserves both sales. Snapshot, pairing and backup restore derive quantities from movements.
- K12.05: current-branch PIN-protected batch list, date/cost warnings, legacy review labels, and reasoned owner/manager batch counts. Legacy rows without linked receipts never invent stock or participate in allocation.

Expiry dates are keeper-entered records, not certification. Remove expired physical goods and record a reasoned count; the app cannot identify the physical item handed to a customer. Hardware, warehouse transfers and other steps remain outside this release.

## Schema and release

`prisma/changes/20261130_batch_ledger.sql` adds eight columns, two concurrent indexes and two validated foreign keys. Existing rows are retained; old lots default to unlinked legacy. `KAN_BATCH_SCHEMA=1 node scripts/apply-batch-schema.cjs` is an explicit, idempotent additive-only runner with bounded DDL timeouts. No reset or broad schema push is used. Prisma remains 5.22.0. Keep books/backups and prefer a forward fix if rolling back to an older binary that cannot interpret batch allocations.

## Repeatable verification

Run lint, default tests, production build and standalone typecheck. CI renders 65 routes at four widths and runs all existing workflows plus `python scripts/check-batches.py --base http://localhost:3100` (360/390/1440).

For scoped database and real HTTP checks, create a private TEMP manifest with `KAN_BATCH_FIXTURE=1 node scripts/step12-fixture.cjs create <TEMP manifest>`. Confirm the database identity privately before any deployed test. The manifest basename must match `kan-step12-batches-<UUID>.json`; credentials are test-only, never printed or committed.

Run `KAN_BATCH_INTEGRATION=1 KAN_BATCH_MANIFEST=<manifest> npx vitest run __tests__/batch-accounting.integration.test.ts`; setting `KAN_BATCH_BASE_URL` selects actual deployed HTTP rather than direct route invocation. Then run `KAN_BATCH_FIXTURE=1 python scripts/check-batches.py --base <URL> --fixture <manifest>`. Use status before cleanup; cleanup verifies generated business identities and absence, then removes the private manifest. Never run these helpers against a merchant business.

Expected browser fixture: receive LATE 2 at 3,000; EARLY 2 at 2,000; EXPIRED 3 at 1,000; UNDATED 1 at 2,500. Cash sale 3 costs 7,000; credit sale 4 costs 10,500 including an estimated unallocated slice. Void credit, count expired units to zero: stock 2 (LATE 1, UNDATED 1), deni 0, expected/count cash 65,000 and variance 0. Fresh restore, reconnect, replica and original-backup replay must preserve IDs and totals.

Database fixture: reject foreign/expired/forged-cost allocations without acknowledgements; concurrent sales preserve negative lot stock; repeated original void and replay add nothing; both fresh snapshots reconcile. All generated probes are deleted with absence asserted.

## Evidence and deployment gate

Local verification: lint, 301 default tests (17 opt-in skipped), production build (107 pages), standalone typecheck and Prisma validation passed. The existing nine browser workflows and 260 renders passed. The isolated Neon concurrency/replay/expiry/cost/scope/void/close integration passed with probe cleanup. Final offline batch browser passed at 360/390/1440 with no page errors/overflow; screenshots reviewed. Fresh unmocked local HTTP/Neon browser passed receipt/sale/credit/void/count/close, fresh restore/reconnect/replica and original-backup replay. Its generated business was 2356c1a1-21e7-46d1-9028-46f44943f8c0; main shop f35fd2e8-b147-43cf-9dcd-09b8b3c02fe7. Expected stock 2, lot balances 0/0/1/1, deni 0, cash 65,000 and variance 0 reconciled. Source stock 7/3 and foreign control 3 were unchanged. Scoped cleanup verified both generated businesses absent and removed the private manifest; deployed checks remain gated below.

Failed browser attempts are excluded from acceptance: the first found that a warning toast hid the Receipt shortcut after a correctly committed sale; warnings now render separately. Another reached the expected books but reported root hydration recovery on uncached Stock navigation. The corrected offline setup visits Stock and the other exercised routes before disconnecting. This is warm-cache offline acceptance; complete unvisited-route/PWA update coverage remains K46. Partial generated cloud state was reconciled and fixture cleanup verified before a fresh retry. Exact commit CI, READY production alias and successful scoped deployed acceptance must be recorded in commit status `acceptance/batches` before completion is reported. Automated drills do not count as real shop days.
