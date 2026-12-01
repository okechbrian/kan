-- Additive pricing cache and immutable sale-line audit. Legacy rows stay empty.
ALTER TABLE "Product" ADD COLUMN IF NOT EXISTS "promotion" TEXT NOT NULL DEFAULT '';
ALTER TABLE "SaleLine" ADD COLUMN IF NOT EXISTS "pricing" TEXT NOT NULL DEFAULT '';
