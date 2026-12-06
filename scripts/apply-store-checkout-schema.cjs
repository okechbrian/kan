const { PrismaClient } = require("@prisma/client");
const fs = require("node:fs");

async function main() {
  if (process.env.KAN_CHECKOUT_SCHEMA !== "1") throw new Error("Explicit checkout schema opt-in required");
  process.loadEnvFile(".env.local");
  const db = new PrismaClient();
  try {
    await db.$transaction(async tx => {
      await tx.$executeRawUnsafe("SET LOCAL lock_timeout='3s'");
      await tx.$executeRawUnsafe("SET LOCAL statement_timeout='15s'");
      await tx.$executeRawUnsafe(fs.readFileSync("prisma/changes/20261206_storefront_checkout.sql", "utf8"));
    }, { timeout: 30000 });
    await db.storeOrder.findFirst({ select: { checkout_hash: true } });
    console.info("Storefront checkout column applied and readable");
  } finally {
    await db.$disconnect();
  }
}

main().catch(error => {
  console.error("Checkout migration failed:", error.code ?? error.errorCode ?? error.name);
  process.exitCode = 1;
});
