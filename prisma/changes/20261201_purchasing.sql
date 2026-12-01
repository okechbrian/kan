-- Additive order/event schema. Legacy purchases are never auto-received.
ALTER TABLE "Purchase" ADD COLUMN IF NOT EXISTS "ledger_managed" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Purchase" ADD COLUMN IF NOT EXISTS "business_id" TEXT;
ALTER TABLE "Purchase" ADD COLUMN IF NOT EXISTS "reference" TEXT;
ALTER TABLE "Purchase" ADD COLUMN IF NOT EXISTS "manifest" JSONB;
CREATE UNIQUE INDEX IF NOT EXISTS "Purchase_shop_id_reference_key" ON "Purchase"("shop_id","reference");
CREATE TABLE IF NOT EXISTS "PurchaseEvent" (
 "id" TEXT PRIMARY KEY, "business_id" TEXT NOT NULL, "shop_id" TEXT NOT NULL REFERENCES "Shop"("id") ON DELETE CASCADE,
 "supplier_id" TEXT NOT NULL REFERENCES "Supplier"("id") ON DELETE RESTRICT,
 "purchase_id" TEXT NOT NULL REFERENCES "Purchase"("id") ON DELETE RESTRICT,
 "kind" TEXT NOT NULL, "reference" TEXT NOT NULL, "note" TEXT NOT NULL DEFAULT '', "occurred_on" TEXT NOT NULL, "manifest" JSONB NOT NULL,
 "receipt_id" TEXT REFERENCES "PurchaseEvent"("id") ON DELETE RESTRICT,
 "ledger_entry_id" TEXT UNIQUE REFERENCES "SupplierLedgerEntry"("id") ON DELETE RESTRICT,
 "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 CONSTRAINT "PurchaseEvent_kind_check" CHECK (("kind"='receive' AND "receipt_id" IS NULL) OR ("kind"='return' AND "receipt_id" IS NOT NULL)),
 CONSTRAINT "PurchaseEvent_supplier_id_kind_reference_key" UNIQUE ("supplier_id","kind","reference")
);
CREATE INDEX IF NOT EXISTS "PurchaseEvent_shop_id_purchase_id_created_at_id_idx" ON "PurchaseEvent"("shop_id","purchase_id","created_at","id");
ALTER TABLE "SupplierLedgerEntry" DROP CONSTRAINT IF EXISTS "SupplierLedgerEntry_kind_amount_check";
ALTER TABLE "SupplierLedgerEntry" ADD CONSTRAINT "SupplierLedgerEntry_kind_amount_check" CHECK (("kind" IN ('bill','receipt','refund') AND "amount">0 OR "kind" IN ('payment','purchase_return') AND "amount"<0 OR "kind"='reversal' AND "amount"<>0) AND (("kind"='reversal')=("reversal_of" IS NOT NULL)));
