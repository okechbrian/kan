ALTER TABLE "MerchantProfile" ADD COLUMN IF NOT EXISTS "revision" INTEGER NOT NULL DEFAULT 0;
CREATE INDEX IF NOT EXISTS "MerchantProfile_public_recent_idx"
  ON "MerchantProfile" ("created_at" DESC, "id" DESC) WHERE "active" AND "revision" > 0;
