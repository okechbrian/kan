const { PrismaClient } = require("@prisma/client");
const { readFileSync } = require("node:fs");

async function main() {
  if (process.env.KAN_CHECKOUT_SOURCE_SCHEMA !== "1") throw new Error("Explicit checkout source schema opt-in required");
  process.loadEnvFile(".env.local");
  const db = new PrismaClient();
  try {
    const sql = readFileSync("prisma/changes/20261207_store_checkout_source.sql", "utf8");
    await db.$transaction(async tx => {
      await tx.$executeRawUnsafe("SET LOCAL lock_timeout='3s'");
      await tx.$executeRawUnsafe(sql);
    }, { timeout: 10000 });
    await db.storeOrder.findFirst({ select: { checkout_source: true } });
    console.info("Store checkout source schema applied and readable");
  } finally {
    await db.$disconnect();
  }
}

main().catch(error => {
  console.error("Store checkout source migration failed:", error.code ?? error.errorCode ?? error.name);
  process.exitCode = 1;
});
