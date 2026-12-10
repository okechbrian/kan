CREATE TABLE IF NOT EXISTS "RecipeVersion" (
  "id" TEXT PRIMARY KEY,
  "shop_id" TEXT NOT NULL REFERENCES "Shop"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "output_id" TEXT NOT NULL,
  "version" INTEGER NOT NULL CHECK ("version" > 0),
  "output_name" TEXT NOT NULL,
  "output_unit" TEXT NOT NULL,
  "yield_qty" INTEGER NOT NULL CHECK ("yield_qty" > 0),
  "ingredients" JSONB NOT NULL,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX IF NOT EXISTS "RecipeVersion_shop_id_output_id_version_key" ON "RecipeVersion"("shop_id", "output_id", "version");
