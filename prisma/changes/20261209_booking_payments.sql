ALTER TABLE "BookingService" ADD COLUMN IF NOT EXISTS "price_ugx" INTEGER NOT NULL DEFAULT 0 CHECK ("price_ugx" >= 0);
ALTER TABLE "Booking" ADD COLUMN IF NOT EXISTS "price_ugx" INTEGER CHECK ("price_ugx" >= 0);
ALTER TABLE "Booking" ADD COLUMN IF NOT EXISTS "completed_at" TIMESTAMP(3);
CREATE TABLE IF NOT EXISTS "BookingPayment" (
  "id" TEXT PRIMARY KEY,
  "booking_id" TEXT NOT NULL REFERENCES "Booking"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "amount_ugx" INTEGER NOT NULL CHECK ("amount_ugx" <> 0),
  "reference" TEXT NOT NULL,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX IF NOT EXISTS "BookingPayment_booking_id_reference_key" ON "BookingPayment"("booking_id", "reference");
