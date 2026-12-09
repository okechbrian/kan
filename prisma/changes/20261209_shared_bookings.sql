ALTER TABLE "Booking"
  ADD COLUMN IF NOT EXISTS "staff_id" TEXT,
  ADD COLUMN IF NOT EXISTS "service_id" TEXT,
  ADD COLUMN IF NOT EXISTS "revision" INTEGER NOT NULL DEFAULT 0;
CREATE INDEX IF NOT EXISTS "Booking_shop_id_staff_id_scheduled_at_idx"
  ON "Booking" ("shop_id", "staff_id", "scheduled_at");
CREATE TABLE IF NOT EXISTS "BookingService" (
  "id" TEXT PRIMARY KEY,
  "shop_id" TEXT NOT NULL REFERENCES "Shop"("id") ON DELETE CASCADE,
  "name" TEXT NOT NULL,
  "duration_min" INTEGER NOT NULL CHECK ("duration_min" BETWEEN 5 AND 480),
  "active" BOOLEAN NOT NULL DEFAULT true
);
CREATE INDEX IF NOT EXISTS "BookingService_shop_id_active_idx" ON "BookingService" ("shop_id", "active");
CREATE TABLE IF NOT EXISTS "BookingHours" (
  "shop_id" TEXT NOT NULL REFERENCES "Shop"("id") ON DELETE CASCADE,
  "user_id" TEXT NOT NULL,
  "weekday" INTEGER NOT NULL CHECK ("weekday" BETWEEN 0 AND 6),
  "opens" INTEGER NOT NULL CHECK ("opens" BETWEEN 0 AND 1439),
  "closes" INTEGER NOT NULL CHECK ("closes" BETWEEN 1 AND 1440),
  PRIMARY KEY ("shop_id", "user_id", "weekday"),
  CHECK ("opens" < "closes")
);
