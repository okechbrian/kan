const { PrismaClient } = require("@prisma/client");
const { readFileSync } = require("node:fs");

async function main() {
  if (process.env.KAN_BOOKING_SCHEMA !== "1") throw new Error("Explicit booking migration opt-in required");
  process.loadEnvFile(".env.local");
  const db = new PrismaClient();
  try {
    await db.$transaction(async tx => {
      await tx.$executeRawUnsafe("SET LOCAL lock_timeout='3s'");
      const sql = readFileSync("prisma/changes/20261209_booking_payments.sql", "utf8");
      for (const statement of sql.split(";").map(part => part.trim()).filter(Boolean)) {
        await tx.$executeRawUnsafe(statement);
      }
    }, { timeout: 25000 });
    await db.booking.findFirst({ select: { price_ugx: true, completed_at: true } });
    await db.bookingService.count();
    await db.bookingPayment.count();
    console.info("Booking payment schema applied and readable");
  } finally {
    await db.$disconnect();
  }
}
main().catch(error => {
  console.error("Booking migration failed:", error.code ?? error.name);
  process.exitCode = 1;
});
