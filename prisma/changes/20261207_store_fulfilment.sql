ALTER TABLE "Sale" ADD COLUMN IF NOT EXISTS "delivery_fee" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "StoreOrder" ADD COLUMN IF NOT EXISTS "revision" INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS "tracking_number" TEXT NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS "sale_id" TEXT REFERENCES "Sale"("id") ON DELETE SET NULL;
CREATE UNIQUE INDEX IF NOT EXISTS "StoreOrder_sale_id_key" ON "StoreOrder"("sale_id");
CREATE TABLE IF NOT EXISTS "StoreReservation" (
    "id" TEXT PRIMARY KEY,
    "order_id" TEXT NOT NULL REFERENCES "StoreOrder"("id") ON DELETE CASCADE,
    "product_id" TEXT NOT NULL,
    "batch_id" TEXT,
    "quantity" INTEGER NOT NULL CHECK ("quantity" > 0)
);
CREATE INDEX IF NOT EXISTS "StoreReservation_order_id_idx" ON "StoreReservation"("order_id");
CREATE INDEX IF NOT EXISTS "StoreReservation_product_id_idx" ON "StoreReservation"("product_id");
