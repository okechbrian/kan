ALTER TABLE "LaundryTicket"
  ADD COLUMN IF NOT EXISTS "kind" TEXT NOT NULL DEFAULT 'laundry',
  ADD COLUMN IF NOT EXISTS "due_on" DATE,
  ADD COLUMN IF NOT EXISTS "measurements" TEXT;

ALTER TABLE "LaundryTicket"
  DROP CONSTRAINT IF EXISTS "LaundryTicket_status_check",
  DROP CONSTRAINT IF EXISTS "LaundryTicket_kind_details_check",
  ADD CONSTRAINT "LaundryTicket_kind_details_check" CHECK (
    ("kind" = 'laundry' AND "due_on" IS NULL AND "measurements" IS NULL
      AND "status" IN ('received', 'washing', 'ready', 'collected'))
    OR ("kind" = 'fashion' AND "due_on" IS NOT NULL AND "measurements" IS NOT NULL
      AND length(trim("measurements")) BETWEEN 1 AND 1000
      AND "status" IN ('received', 'in_progress', 'ready', 'collected'))
  );

CREATE INDEX IF NOT EXISTS "LaundryTicket_shop_id_kind_status_number_idx"
  ON "LaundryTicket" ("shop_id", "kind", "status", "number");
