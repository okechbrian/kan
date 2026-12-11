ALTER TABLE "ProductionRun" ADD COLUMN IF NOT EXISTS "posted_code" TEXT;
ALTER TABLE "ProductionRun" ADD COLUMN IF NOT EXISTS "manifest" JSONB;
CREATE UNIQUE INDEX IF NOT EXISTS "ProductionRun_shop_id_posted_code_key" ON "ProductionRun"("shop_id", "posted_code");
