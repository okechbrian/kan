CREATE TABLE IF NOT EXISTS "MarketplaceOrder" (
  "shop_id" TEXT NOT NULL REFERENCES "Shop"("id") ON DELETE CASCADE,
  "store_key" TEXT NOT NULL,
  "external_id" TEXT NOT NULL,
  "order_number" TEXT NOT NULL,
  "status" TEXT NOT NULL,
  "total" INTEGER NOT NULL,
  "ordered_at" TIMESTAMP(3) NOT NULL,
  "modified_at" TIMESTAMP(3) NOT NULL,
  "lines" JSONB NOT NULL,
  PRIMARY KEY ("shop_id", "store_key", "external_id")
);
CREATE INDEX IF NOT EXISTS "MarketplaceOrder_shop_id_store_key_ordered_at_external_id_idx"
  ON "MarketplaceOrder" ("shop_id", "store_key", "ordered_at", "external_id");
CREATE TABLE IF NOT EXISTS "MarketplaceSync" (
  "shop_id" TEXT NOT NULL REFERENCES "Shop"("id") ON DELETE CASCADE,
  "store_key" TEXT NOT NULL,
  "task" TEXT NOT NULL,
  "status" TEXT NOT NULL,
  "message" TEXT NOT NULL,
  "attempted_at" TIMESTAMP(3) NOT NULL,
  PRIMARY KEY ("shop_id", "store_key", "task")
);
