-- Additive shared holds. Legacy local text orders are never converted automatically.
CREATE TABLE IF NOT EXISTS "HeldOrder" (
 "id" TEXT PRIMARY KEY, "business_id" TEXT NOT NULL REFERENCES "Business"("id") ON DELETE RESTRICT,
 "shop_id" TEXT NOT NULL REFERENCES "Shop"("id") ON DELETE RESTRICT,
 "reference" TEXT NOT NULL, "customer_id" TEXT REFERENCES "Customer"("id") ON DELETE RESTRICT,
 "customer_name" TEXT NOT NULL DEFAULT '', "customer_phone" TEXT NOT NULL DEFAULT '',
 "manifest" JSONB NOT NULL, "status" TEXT NOT NULL DEFAULT 'held', "revision" INTEGER NOT NULL DEFAULT 1,
 "invoice_id" TEXT UNIQUE, "invoice" JSONB,
 "created_by" TEXT NOT NULL REFERENCES "User"("id") ON DELETE RESTRICT,
 "note" TEXT NOT NULL DEFAULT '', "cancel_reason" TEXT NOT NULL DEFAULT '',
 "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 CONSTRAINT "HeldOrder_shop_id_reference_key" UNIQUE ("shop_id","reference"),
 CONSTRAINT "HeldOrder_state_check" CHECK ("status" IN ('held','invoiced','completed','cancelled') AND "revision">0 AND (("invoice_id" IS NULL)=("invoice" IS NULL)) AND ("status"<>'invoiced' OR "invoice_id" IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS "HeldOrder_shop_id_status_created_at_id_idx" ON "HeldOrder"("shop_id","status","created_at","id");
CREATE INDEX IF NOT EXISTS "HeldOrder_business_id_created_at_idx" ON "HeldOrder"("business_id","created_at");
ALTER TABLE "Sale" ADD COLUMN IF NOT EXISTS "held_order_id" TEXT REFERENCES "HeldOrder"("id") ON DELETE RESTRICT;
CREATE UNIQUE INDEX IF NOT EXISTS "Sale_held_order_id_key" ON "Sale"("held_order_id");
