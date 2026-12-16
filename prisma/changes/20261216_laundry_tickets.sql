CREATE TABLE IF NOT EXISTS "LaundryTicket" (
  "id" TEXT PRIMARY KEY,
  "shop_id" TEXT NOT NULL REFERENCES "Shop"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "number" INTEGER NOT NULL CHECK ("number" > 0),
  "customer_name" TEXT NOT NULL,
  "items" TEXT NOT NULL,
  "piece_count" INTEGER NOT NULL CHECK ("piece_count" BETWEEN 1 AND 9999),
  "status" TEXT NOT NULL DEFAULT 'received' CHECK ("status" IN ('received', 'washing', 'ready', 'collected')),
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS "LaundryTicket_shop_id_number_key" ON "LaundryTicket" ("shop_id", "number");
CREATE INDEX IF NOT EXISTS "LaundryTicket_shop_id_status_number_idx" ON "LaundryTicket" ("shop_id", "status", "number");
