ALTER TABLE "StoreOrder" ADD COLUMN IF NOT EXISTS "review_key_hash" TEXT;
ALTER TABLE "Review"
    ALTER COLUMN "customer" SET DEFAULT '',
    ADD COLUMN IF NOT EXISTS "order_id" TEXT REFERENCES "StoreOrder"("id") ON DELETE CASCADE,
    ADD COLUMN IF NOT EXISTS "public_consent" BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN IF NOT EXISTS "reviewed_at" TIMESTAMP(3),
    ADD COLUMN IF NOT EXISTS "withdrawn_at" TIMESTAMP(3),
    ADD COLUMN IF NOT EXISTS "revision" INTEGER NOT NULL DEFAULT 0;
CREATE UNIQUE INDEX IF NOT EXISTS "Review_order_id_key" ON "Review"("order_id");
CREATE INDEX IF NOT EXISTS "Review_verified_shop_recent_idx" ON "Review"("shop_id", "created_at" DESC, "id" DESC) WHERE "order_id" IS NOT NULL;
