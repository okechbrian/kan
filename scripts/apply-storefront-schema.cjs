const { PrismaClient } = require("@prisma/client");
const fs = require("node:fs");

async function main() {
  if (process.env.KAN_STOREFRONT_SCHEMA !== "1") throw new Error("Explicit storefront schema opt-in required");
  process.loadEnvFile(".env.local");
  const db = new PrismaClient();
  try {
    await db.$transaction(async tx => {
      await tx.$executeRawUnsafe("SET LOCAL lock_timeout='3s'");
      await tx.$executeRawUnsafe("SET LOCAL statement_timeout='15s'");
      await tx.$executeRawUnsafe(fs.readFileSync("prisma/changes/20261206_storefront_publication.sql", "utf8"));
    }, { timeout: 30000 });
    await db.storefront.findFirst({ select: { product_ids: true, revision: true } });
    console.info("Storefront publication columns applied and readable");
  } finally {
    await db.$disconnect();
  }
}

main().catch(error => {
  console.error("Storefront migration failed:", error.code ?? error.name);
  process.exitCode = 1;
});
