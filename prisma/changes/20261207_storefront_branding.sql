ALTER TABLE "Storefront"
    ADD COLUMN IF NOT EXISTS "brand_name" TEXT NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS "logo" TEXT NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS "accent" TEXT NOT NULL DEFAULT 'kan',
    ADD COLUMN IF NOT EXISTS "custom_slug" TEXT;
CREATE TABLE IF NOT EXISTS "StorefrontAlias" (
    "slug" TEXT PRIMARY KEY,
    "storefront_id" TEXT NOT NULL REFERENCES "Storefront"("id") ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS "StorefrontAlias_storefront_id_idx" ON "StorefrontAlias"("storefront_id");
