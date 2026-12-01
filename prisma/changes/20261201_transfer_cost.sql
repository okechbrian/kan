-- Preserve cost uncertainty when unallocated stock moves between locations.
ALTER TABLE "Batch" ADD COLUMN IF NOT EXISTS "cost_estimated" BOOLEAN NOT NULL DEFAULT false;
