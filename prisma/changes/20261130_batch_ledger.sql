-- Additive Step 12 only. Preserve legacy rows as unlinked; no fabricated receipts.
ALTER TABLE "Batch" ADD COLUMN IF NOT EXISTS "ledger_tracked" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Batch" ADD COLUMN IF NOT EXISTS "batch_code" TEXT NOT NULL DEFAULT '';
ALTER TABLE "Batch" ADD COLUMN IF NOT EXISTS "receive_id" TEXT NOT NULL DEFAULT '';
ALTER TABLE "Batch" ADD COLUMN IF NOT EXISTS "unit_cost" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "Batch" ADD COLUMN IF NOT EXISTS "manufactured_date" TIMESTAMP(3);
ALTER TABLE "SaleLine" ADD COLUMN IF NOT EXISTS "batch_id" TEXT;
ALTER TABLE "StockMovement" ADD COLUMN IF NOT EXISTS "batch_id" TEXT;
ALTER TABLE "StockMovement" ADD COLUMN IF NOT EXISTS "unit_cost" INTEGER;
CREATE INDEX CONCURRENTLY IF NOT EXISTS "SaleLine_batch_id_idx" ON "SaleLine"("batch_id");
DO $$ BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'SaleLine_batch_id_fkey' AND conrelid = '"SaleLine"'::regclass) THEN
  ALTER TABLE "SaleLine" ADD CONSTRAINT "SaleLine_batch_id_fkey" FOREIGN KEY ("batch_id") REFERENCES "Batch"("id") ON DELETE NO ACTION ON UPDATE NO ACTION NOT VALID;
 END IF;
END $$;
ALTER TABLE "SaleLine" VALIDATE CONSTRAINT "SaleLine_batch_id_fkey";
CREATE INDEX CONCURRENTLY IF NOT EXISTS "StockMovement_batch_id_idx" ON "StockMovement"("batch_id");
DO $$ BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'StockMovement_batch_id_fkey' AND conrelid = '"StockMovement"'::regclass) THEN
  ALTER TABLE "StockMovement" ADD CONSTRAINT "StockMovement_batch_id_fkey" FOREIGN KEY ("batch_id") REFERENCES "Batch"("id") ON DELETE NO ACTION ON UPDATE NO ACTION NOT VALID;
 END IF;
END $$;
ALTER TABLE "StockMovement" VALIDATE CONSTRAINT "StockMovement_batch_id_fkey";
