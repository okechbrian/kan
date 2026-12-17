CREATE TABLE IF NOT EXISTS "SaleSerial" (
  "id" TEXT PRIMARY KEY,
  "business_id" TEXT NOT NULL,
  "shop_id" TEXT NOT NULL,
  "sale_id" TEXT NOT NULL REFERENCES "Sale"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "product_id" TEXT NOT NULL,
  "product_name" TEXT NOT NULL,
  "serial" TEXT NOT NULL CHECK ("serial" ~ '^[A-Z0-9]{6,40}$'),
  "warranty_months" INTEGER NOT NULL CHECK ("warranty_months" BETWEEN 0 AND 120),
  "warranty_until" DATE,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CHECK (("warranty_months" = 0) = ("warranty_until" IS NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS "SaleSerial_business_id_serial_key" ON "SaleSerial" ("business_id", "serial");
CREATE INDEX IF NOT EXISTS "SaleSerial_sale_id_product_id_idx" ON "SaleSerial" ("sale_id", "product_id");
