const { PrismaClient } = require("@prisma/client");
const fs = require("node:fs");

async function main() {
  if (process.env.KAN_REVIEW_SCHEMA !== "1") throw new Error("Explicit storefront review schema opt-in required");
  process.loadEnvFile(".env.local");
  const db = new PrismaClient();
  try {
    await db.$transaction(async tx => {
      await tx.$executeRawUnsafe("SET LOCAL lock_timeout='3s'");
      await tx.$executeRawUnsafe("SET LOCAL statement_timeout='15s'");
      const sql = fs.readFileSync("prisma/changes/20261207_verified_store_reviews.sql", "utf8");
      for (const statement of sql.split(";").map(s => s.trim()).filter(Boolean)) await tx.$executeRawUnsafe(statement);
    }, { timeout: 30000 });
    await db.storeOrder.findFirst({ select: { review_key_hash: true, review: { select: { public_consent: true } } } });
    console.info("Verified review schema applied and readable");
  } finally {
    await db.$disconnect();
  }
}

main().catch(error => {
  console.error("Verified review migration failed:", error.code ?? error.errorCode ?? error.name);
  process.exitCode = 1;
});
