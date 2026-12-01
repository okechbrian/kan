-- Additive only. Existing supplier balances are legacy, never automatically posted.
ALTER TABLE "Supplier" ADD COLUMN IF NOT EXISTS "ledger_managed" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Supplier" ADD COLUMN IF NOT EXISTS "normalized_name" TEXT;
ALTER TABLE "Supplier" ADD COLUMN IF NOT EXISTS "ledger_revision" INTEGER NOT NULL DEFAULT 0;
CREATE UNIQUE INDEX IF NOT EXISTS "Supplier_shop_id_normalized_name_key" ON "Supplier"("shop_id", "normalized_name");
CREATE TABLE IF NOT EXISTS "SupplierLedgerEntry" (
 "id" TEXT PRIMARY KEY, "business_id" TEXT NOT NULL, "shop_id" TEXT NOT NULL REFERENCES "Shop"("id") ON DELETE CASCADE,
 "supplier_id" TEXT NOT NULL REFERENCES "Supplier"("id") ON DELETE RESTRICT,
 "kind" TEXT NOT NULL, "amount" INTEGER NOT NULL, "reference" TEXT NOT NULL, "note" TEXT NOT NULL DEFAULT '',
 "occurred_on" TEXT NOT NULL, "user_id" TEXT NOT NULL, "account_id" TEXT NOT NULL,
 "reversal_of" TEXT UNIQUE REFERENCES "SupplierLedgerEntry"("id") ON DELETE RESTRICT,
 "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 CONSTRAINT "SupplierLedgerEntry_kind_amount_check" CHECK (("kind"='bill' AND "amount">0 OR "kind"='payment' AND "amount"<0 OR "kind"='reversal' AND "amount"<>0) AND (("kind"='reversal')=("reversal_of" IS NOT NULL))),
 CONSTRAINT "SupplierLedgerEntry_supplier_id_kind_reference_key" UNIQUE ("supplier_id","kind","reference")
);
CREATE INDEX IF NOT EXISTS "SupplierLedgerEntry_shop_id_supplier_id_created_at_id_idx" ON "SupplierLedgerEntry"("shop_id","supplier_id","created_at","id");
