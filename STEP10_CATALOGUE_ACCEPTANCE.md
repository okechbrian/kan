# Step 10: full product catalogue

D58 authorizes this catalogue step while **seven real shop days remain pending**. Resend live delivery is still deferred. Step 11 bulk/branch import needs the next owner instruction; physical camera/scanner acceptance remains Step 50.

## Delivered scope and operator flow

1. Unlock the connected till as owner or manager and open Products. Add a name, fixed unit, whole-UGX prices, optional brand/codes/image, reorder level and opening quantity. Supported units: pc, kg, g, l, ml, m, packet, dozen and sachet. Counts remain integers; no unit conversion. New blank SKUs receive a generated code.
2. Edit metadata/price without rewriting stock or old receipts. After stock movements or sale lines, the unit is locked: create a separate sellable pack instead. Later stock changes go through Receive/Adjustment. Historical legacy units remain readable/editable without allowing new free-typed units.
3. Add variant of a base product, choose a label such as Blue / M, and give it an independent code, price and stock. Parent and variant do not share or multiply stock. No nested variants or reparenting existing SKUs. Archive/restore never deletes books; linked variants retain their own active state.
4. Codes are optional, unique per branch (including archived products), case-normalized for lookup. Numeric barcodes retain leading zeros. Sell accepts barcode or plain SKU/QR text followed by Enter; name/brand/variant search also works. No barcode, printer or GPS is required. Negative stock remains allowed with warning.
5. Upload JPEG/PNG/WebP up to 8 MB/25 megapixels. The browser strips metadata and downsizes to a bounded raster thumbnail (90,000 characters). HTTPS image URLs remain optional external links. Uploads are private branch resources after sync, fetched with a device bearer header and cached offline; the token is never in the URL. Full snapshots omit image bytes, and cache writes do not enter the outbox. Uploading device retains its image through reference conversion; image removal invalidates old cache/private bytes.
6. Unlock and let Sync acknowledge pending work. A transient failure leaves local books intact. Duplicate codes/foreign parents/unsafe values/quota violations are refused without acknowledgement; keep a backup for owner review. Active SKU quota is enforced across the business. Outbox requests respect a 1 MB UTF-8 budget without splitting transaction groups.
7. Download backups outside the browser/device. They include cached uploaded images and warn about missing caches. Connect and view missing images before another backup where possible; financial backup/restore still works offline. External image links cannot guarantee offline recovery. Follow STEP09_RECOVERY_ACCEPTANCE.md for loss/restore/reconnect.

## Inventory and verification

| ID | Capability | Evidence |
|---|---|---|
| K10.01 | Fixed units, integer UGX, metadata validation | Shared validation, bad integer/image/unit regressions; metre added under D58 |
| K10.02 | Create/edit/archive/reactivate, atomic opening stock | Real IndexedDB rollback/outbox tests; browser UI workflow |
| K10.03 | Brand/SKU/barcode and QR-SKU lookup | Leading-zero barcode and lowercase SKU Enter sale offline |
| K10.04 | Independent variants and historical invariants | Own stock/price, parent isolation, immutable parent/unit; old receipt prices unchanged |
| K10.05 | Upload/preview/remove, private cloud fetch/cache and backup | Byte-identical source/fresh replica/recovered image; snapshots exclude bytes; unauthenticated 401, foreign image 404 |
| K10.06 | Permissions, quota, cloud/deployment acceptance | Manager allowed, attendant/foreign variant denied without ack; business active SKU limit regression; isolated HTTP/Neon drill and current-commit acceptance check |

Local lint and 286 tests passed (15 opt-in tests skipped in the default suite; the two Postgres sync integration tests were also run and passed separately). Local browser workflow passed at 360/390/1440 pixels with actual offline IndexedDB. Phone/desktop screenshots inspected for editor and cards. The regular browser suite covers till cash/expense/close, onboarding, recovery, backup recovery, pairing, staff and branch overview. Render gate covers 260 cases. Unit tests cover atomic opening rollback, stock/receipt invariants, archive/code reservation, quota, tenant/role denial, private image isolation/cache/recovery and body-size transaction boundaries. Opt-in Postgres sync integration passed both concurrent/replay and credit/collection/void/close cases, including scoped cleanup. Its serializable/deadline errors were retried, never treated as acknowledgements.

Unmocked HTTP catalogue drill on the local production build passed against the configured Neon database: fixture business `6a42a970-a5ef-4b13-965b-8f24bfeab61d`, branch `49a941ef-8ab3-4d7e-89b5-acb9ba3583e0`. One cash sale `29566673-60d1-4eac-9570-59d3f05b9a3b` totalled UGX 33,000 with original unit prices 15,000/18,000. Base stock 1 and variant stock 2; later base price 17,000. Shift `3d61ca82-307c-4ae9-8b9f-716b7636003b` closed at UGX 83,000 (float 50,000 + cash 33,000), variance 0. A separately created zero-stock variant copied the private image by authenticated reference; fresh pairing cached identical bytes. Both generated businesses were deleted with absence asserted and the private manifest removed. No merchant data/storage was cleared.

Earlier attempts stopped on test offline-transition, pre-pull timing and an ambiguous legacy test locator. Failed attempts are not passes. Partial cloud fixture state was reconciled and scoped-cleaned before a fresh successful run. An additional regression reproduced a same-batch unit/history bypass before enforcing history from incoming mutations as well as committed rows.

## Schema and deployment gate

Prisma stays at installed 5.22.0. `prisma/changes/20261130_catalogue_variants.sql` adds nullable self-parent, default empty variant label/private photo bytes, a concurrent parent index and validated FK. `KAN_CATALOGUE_SCHEMA=1 node scripts/apply-catalogue-schema.cjs` applies only reviewed additive statements with lock/time limits. Applied and verified against the same database identity as Vercel production; no db push/reset. Existing deployed code ignores the new columns. Application rollback retains data/columns.

Run lint, full tests, production build, then standalone typecheck; run the browser/render checks. CI includes the catalogue drill. After push, require current SHA CI success, Vercel READY/production alias, health/unauthenticated checks and a new isolated **production** HTTP catalogue drill with confirmed cleanup. The `acceptance/catalogue` commit status is success only after those gates; a pushed commit alone is not deployed acceptance. Production evidence belongs to that exact commit check, avoiding a new code SHA just to record its deployment ID.

No claim of seven real shop days, field completion, camera/reader hardware acceptance, bulk/branch import, storefront publishing, or full Konna parity is made by this step.
