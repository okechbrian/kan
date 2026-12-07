const { PrismaClient } = require("@prisma/client");
const { readFileSync } = require("node:fs");

async function main() {
  if (process.env.KAN_MARKETPLACE_SCHEMA !== "1") throw new Error("Explicit marketplace schema opt-in required");
  process.loadEnvFile(".env.local");
  const db = new PrismaClient();
  try {
    const sql = readFileSync("prisma/changes/20261207_woocommerce_connector.sql", "utf8");
    await db.$transaction(async tx => {
      await tx.$executeRawUnsafe("SET LOCAL lock_timeout='3s'");
      for (const statement of sql.split(";").map(part => part.trim()).filter(Boolean)) {
        await tx.$executeRawUnsafe(statement);
      }
    }, { timeout: 20000 });
    await db.marketplaceOrder.findFirst();
    await db.marketplaceSync.findFirst();
    console.info("Marketplace schema applied and readable");
  } finally {
    await db.$disconnect();
  }
}

main().catch(error => {
  console.error("Marketplace migration failed:", error.code ?? error.errorCode ?? error.name);
  process.exitCode = 1;
});
