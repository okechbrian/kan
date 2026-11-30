-- Additive Step 10 change. No table rebuild or merchant data deletion.
ALTER TABLE "Product" ADD COLUMN IF NOT EXISTS "variant_of_id" TEXT;
ALTER TABLE "Product" ADD COLUMN IF NOT EXISTS "variant_label" TEXT NOT NULL DEFAULT '';
ALTER TABLE "Product" ADD COLUMN IF NOT EXISTS "photo_data" TEXT NOT NULL DEFAULT '';
CREATE INDEX CONCURRENTLY IF NOT EXISTS "Product_variant_of_id_idx" ON "Product"("variant_of_id");
DO $$ BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'Product_variant_of_id_fkey' AND conrelid = '"Product"'::regclass) THEN
  ALTER TABLE "Product" ADD CONSTRAINT "Product_variant_of_id_fkey" FOREIGN KEY ("variant_of_id") REFERENCES "Product"("id") ON DELETE NO ACTION ON UPDATE NO ACTION NOT VALID;
 END IF;
END $$;
ALTER TABLE "Product" VALIDATE CONSTRAINT "Product_variant_of_id_fkey";
